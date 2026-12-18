from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import mixins, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from core.approvals import submit_for_approval
from core.images import prepare_image
from core.permissions import HasBusinessProfile
from core.protection import CatalogProtectionMixin
from inventory import service as stock
from inventory.serializers import MovementSerializer, StockAdjustSerializer

from .models import BusinessImage, BusinessProfile, Category, Offer, OfferImage, ProfileStatus, SalePoint
from .search import public_offers, search_offers
from .serializers import (
    BusinessOwnerSerializer,
    BusinessPublicSerializer,
    CategorySerializer,
    ImageSerializer,
    ImageUploadSerializer,
    OfferOwnerSerializer,
    OfferPublicSerializer,
    SalePointSerializer,
)

MAX_IMAGES = 8
COMPARE_MAX = 3


class ReadOnlyOrStaff(permissions.BasePermission):
    def has_permission(self, request, view):
        if request.method in permissions.SAFE_METHODS:
            return True
        return bool(request.user and request.user.is_authenticated and request.user.is_staff)


class CategoryViewSet(viewsets.ModelViewSet):
    serializer_class = CategorySerializer
    permission_classes = [ReadOnlyOrStaff]
    pagination_class = None

    def get_queryset(self):
        qs = Category.objects.all()
        if not (self.request.user.is_authenticated and self.request.user.is_staff):
            qs = qs.filter(is_active=True)
        kind = self.request.query_params.get("kind")
        if kind:
            qs = qs.filter(kind=kind)
        return qs


class OfferViewSet(CatalogProtectionMixin, viewsets.ReadOnlyModelViewSet):
    """Public browsing and search (no sign-in required)."""

    serializer_class = OfferPublicSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        if self.action == "list":
            return search_offers(self.request.query_params)
        return public_offers()

    @action(detail=False, methods=["get"])
    def compare(self, request):
        ids = [int(x) for x in request.query_params.get("ids", "").split(",") if x.strip().isdigit()][:COMPARE_MAX]
        if len(ids) < 2:
            raise ValidationError({"ids": "اختر عرضين على الأقل للمقارنة، وحتى ثلاثة."})
        offers = sorted(public_offers().filter(pk__in=ids), key=lambda o: ids.index(o.pk))
        data = OfferPublicSerializer(offers, many=True, context={"request": request}).data
        units = {o.price_unit for o in offers}
        return Response({
            "offers": data,
            "same_unit": len(units) == 1,
            "note": None if len(units) == 1 else "وحدات السعر مختلفة؛ قارن مع الانتباه لوحدة كل عرض.",
        })

    @action(detail=True, methods=["get"])
    def ratings(self, request, pk=None):
        """Everything the rating sheet in the search page shows: the shop's rating and latest reviews, whether
        this visitor may rate it now, and its competitors (same category), similar products first."""
        from reviews.views import rating_sheet

        offer = self.get_object()
        data = rating_sheet(offer.business, request.user)
        rivals = list(
            public_offers().filter(category_id=offer.category_id, is_available=True)
            .exclude(business_id=offer.business_id)
            .order_by("-business__rating_avg", "-business__rating_count", "price")[:60]
        )
        # The closest product first («كنافة» against «كنافة»), then the best rated (sort keeps that order).
        words = set(offer.title.split())
        rivals.sort(key=lambda r: -len(words & set(r.title.split())))
        unique = {}
        for rival in rivals:  # one product per competing shop
            unique.setdefault(rival.business_id, rival)
        data["competitors"] = OfferPublicSerializer(
            list(unique.values())[:6], many=True, context={"request": request}
        ).data
        return Response(data)


class BusinessViewSet(CatalogProtectionMixin, viewsets.ReadOnlyModelViewSet):
    serializer_class = BusinessPublicSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        qs = BusinessProfile.objects.filter(status=ProfileStatus.ACTIVE).select_related(
            "category", "city", "area"
        ).prefetch_related("work_images", "sale_points__city", "sale_points__area", "sale_points__business")
        p = self.request.query_params
        if p.get("city"):
            qs = qs.filter(city_id=p["city"])
        if p.get("category"):
            qs = qs.filter(category_id=p["category"])
        if p.get("q"):
            from .search import keyword_q

            qs = qs.filter(keyword_q(p["q"], ["name", "description"]))
        return qs.order_by("-rating_avg", "-created_at")


class MyBusinessView(APIView):
    """The signed-in user's own business profile."""

    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get(self, request):
        bp = getattr(request.user, "business_profile", None)
        if bp is None:
            return Response({"detail": "لا يوجد ملف مشروع."}, status=404)
        return Response(BusinessOwnerSerializer(bp, context={"request": request}).data)

    def post(self, request):
        if hasattr(request.user, "business_profile"):
            return Response({"detail": "لديك ملف مشروع بالفعل."}, status=400)
        ser = BusinessOwnerSerializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        bp = ser.save(owner=request.user)
        submit_for_approval(bp, "business")  # visible to customers only after the administrator approves
        return Response(BusinessOwnerSerializer(bp, context={"request": request}).data, status=201)

    def patch(self, request):
        bp = getattr(request.user, "business_profile", None)
        if bp is None:
            return Response({"detail": "لا يوجد ملف مشروع."}, status=404)
        ser = BusinessOwnerSerializer(bp, data=request.data, partial=True, context={"request": request})
        ser.is_valid(raise_exception=True)
        ser.save()
        if bp.status == ProfileStatus.REJECTED:  # corrected after a rejection: ask again
            submit_for_approval(bp, "business")
        return Response(BusinessOwnerSerializer(bp, context={"request": request}).data)


class MyBusinessImagesView(APIView):
    permission_classes = [HasBusinessProfile]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        bp = request.user.business_profile
        if bp.work_images.count() >= MAX_IMAGES * 2:
            return Response({"detail": "وصلت إلى الحد الأعلى لصور الأعمال."}, status=400)
        ser = ImageUploadSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        img = BusinessImage.objects.create(business=bp, image=prepare_image(ser.validated_data["image"], watermark=True))
        return Response(ImageSerializer(img, context={"request": request}).data, status=201)

    def delete(self, request, image_id=None):
        img = get_object_or_404(BusinessImage, pk=image_id, business=request.user.business_profile)
        img.image.delete(save=False)
        img.delete()
        return Response(status=204)


class MyBusinessLogoView(APIView):
    permission_classes = [HasBusinessProfile]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        ser = ImageUploadSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        bp = request.user.business_profile
        bp.logo = prepare_image(ser.validated_data["image"])
        bp.save(update_fields=["logo"])
        return Response(BusinessOwnerSerializer(bp, context={"request": request}).data)


class MyOfferViewSet(viewsets.ModelViewSet):
    """Owner manages own offers. Ownership is enforced by the queryset."""

    serializer_class = OfferOwnerSerializer
    permission_classes = [HasBusinessProfile]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_queryset(self):
        return (
            Offer.objects.filter(business=self.request.user.business_profile, is_deleted=False)
            .select_related("category")
            .prefetch_related("images")
        )

    @transaction.atomic
    def perform_create(self, serializer):
        initial = serializer.validated_data.pop("initial_stock", 0) or 0
        offer = serializer.save(business=self.request.user.business_profile)
        if initial and offer.tracks_stock:
            stock.adjust(offer, initial, actor=self.request.user, note="الكمية الأولية")
            offer.refresh_from_db()

    def perform_update(self, serializer):
        serializer.validated_data.pop("initial_stock", None)
        serializer.save()

    def perform_destroy(self, instance):
        # Soft delete: keeps history of existing orders intact; hides it from the public.
        instance.is_deleted = True
        instance.is_available = False
        instance.save(update_fields=["is_deleted", "is_available", "updated_at"])

    @action(detail=True, methods=["post"], parser_classes=[MultiPartParser, FormParser])
    def images(self, request, pk=None):
        offer = self.get_object()
        if offer.images.count() >= MAX_IMAGES:
            return Response({"detail": f"الحد الأعلى {MAX_IMAGES} صور لكل عرض."}, status=400)
        ser = ImageUploadSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        last = offer.images.order_by("-sort_order").values_list("sort_order", flat=True).first()
        img = OfferImage.objects.create(
            offer=offer, image=prepare_image(ser.validated_data["image"], watermark=True),
            sort_order=0 if last is None else last + 1,
        )
        return Response(ImageSerializer(img, context={"request": request}).data, status=201)

    @action(detail=True, methods=["post"], url_path=r"images/(?P<image_id>\d+)/cover")
    def cover_image(self, request, pk=None, image_id=None):
        """Show this photo first (the one seen in search results)."""
        offer = self.get_object()
        img = get_object_or_404(OfferImage, pk=image_id, offer=offer)
        for n, i in enumerate([img] + [i for i in offer.images.all() if i.pk != img.pk]):
            OfferImage.objects.filter(pk=i.pk).update(sort_order=n)
        return Response({"id": img.pk})

    @action(detail=True, methods=["delete"], url_path=r"images/(?P<image_id>\d+)")
    def delete_image(self, request, pk=None, image_id=None):
        offer = self.get_object()
        img = get_object_or_404(OfferImage, pk=image_id, offer=offer)
        img.image.delete(save=False)
        img.delete()
        return Response(status=204)

    @action(detail=True, methods=["post"])
    def stock(self, request, pk=None):
        offer = self.get_object()
        ser = StockAdjustSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        stock.adjust(offer, ser.validated_data["delta"], actor=request.user, note=ser.validated_data.get("note", ""))
        offer.refresh_from_db()
        return Response(self.get_serializer(offer).data)

    @action(detail=True, methods=["get"])
    def movements(self, request, pk=None):
        offer = self.get_object()
        return Response(MovementSerializer(offer.movements.all()[:100], many=True).data)


class SalePointViewSet(CatalogProtectionMixin, viewsets.ReadOnlyModelViewSet):
    """Real places to see and pick up the products. Ended bazaars are not listed."""

    serializer_class = SalePointSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        qs = SalePoint.objects.filter(business__status=ProfileStatus.ACTIVE).filter(
            Q(ends_on__isnull=True) | Q(ends_on__gte=timezone.localdate())
        ).select_related("business", "city", "area")
        params = self.request.query_params
        for param, field in (("city", "city_id"), ("business", "business_id"), ("category", "business__category_id")):
            if params.get(param, "").isdigit():
                qs = qs.filter(**{field: params[param]})
        if params.get("kind") in SalePoint.Kind.values:
            qs = qs.filter(kind=params["kind"])
        return qs


class MySalePointViewSet(viewsets.ModelViewSet):
    serializer_class = SalePointSerializer
    permission_classes = [HasBusinessProfile]
    pagination_class = None
    MAX_POINTS = 10

    def get_queryset(self):
        return SalePoint.objects.filter(business=self.request.user.business_profile).select_related(
            "business", "city", "area"
        )

    def perform_create(self, serializer):
        if self.get_queryset().count() >= self.MAX_POINTS:
            raise ValidationError({"detail": f"الحد الأعلى {self.MAX_POINTS} نقاط بيع."})
        serializer.save(business=self.request.user.business_profile)
