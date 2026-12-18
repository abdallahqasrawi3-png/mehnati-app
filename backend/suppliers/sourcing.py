"""Sourcing: a supplier acts as the link between the original supplier and the home business.

business asks («طلب توريد») -> suppliers / intermediaries offer a price and name the source ->
the business accepts one offer -> a normal purchase order opens between them, already accepted.
"""
from django.db import transaction
from django.db.models import Q
from rest_framework import mixins, permissions, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from catalog.models import ProfileStatus
from core.exceptions import BusinessRuleError
from core.permissions import HasBusinessProfile, HasSupplierProfile
from notifications.models import Notification
from notifications.service import notify
from orders.models import Fulfillment
from orders.service import create_sourced_purchase_order

from .models import SourcingOffer, SourcingRequest, SupplierProfile
from .serializers import SourcingOfferSerializer, SourcingRequestSerializer


class AcceptSerializer(serializers.Serializer):
    offer = serializers.IntegerField()
    fulfillment = serializers.ChoiceField(choices=Fulfillment.choices, default=Fulfillment.PICKUP)
    address_id = serializers.IntegerField(required=False, allow_null=True)


class SourcingRequestViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Businesses see their own requests. Active suppliers also see the open ones and those they answered."""

    serializer_class = SourcingRequestSerializer

    def get_permissions(self):
        if self.action in ("create", "accept", "close"):
            return [HasBusinessProfile()]
        if self.action == "offer":
            return [HasSupplierProfile()]
        return [permissions.IsAuthenticated()]

    def get_queryset(self):
        user = self.request.user
        mine = Q(business__owner=user)
        supplier = getattr(user, "supplier_profile", None)
        for_supplier = Q(pk__in=[])
        if supplier is not None and supplier.status == ProfileStatus.ACTIVE:
            answered = SourcingOffer.objects.filter(supplier=supplier).values("request_id")
            for_supplier = Q(status=SourcingRequest.Status.OPEN) | Q(pk__in=answered)
        role = self.request.query_params.get("role")
        if role == "business":
            cond = mine
        elif role == "supplier":
            cond = for_supplier & ~mine
        else:
            cond = mine | for_supplier
        return SourcingRequest.objects.filter(cond).select_related("business__city", "category").prefetch_related(
            "offers__supplier__city", "offers__supplier__area"
        )

    def _show(self, pk, status=200):
        return Response(self.get_serializer(self.get_queryset().get(pk=pk)).data, status=status)

    def create(self, request):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        obj = ser.save(business=request.user.business_profile)
        linkers = SupplierProfile.objects.filter(
            status=ProfileStatus.ACTIVE, supplier_type__in=["intermediary", "both"]
        ).exclude(owner=request.user)
        for sp in linkers.select_related("owner")[:50]:
            notify(sp.owner, Notification.Kind.SOURCING, "طلب توريد جديد",
                   f"{obj.business.name} يبحث عن: {obj.title}", "sourcing", obj.pk)
        return self._show(obj.pk, 201)

    @action(detail=True, methods=["post"])
    def offer(self, request, pk=None):
        """The supplier sends, or updates, its offer."""
        obj = self.get_object()
        supplier = request.user.supplier_profile
        if obj.business.owner_id == request.user.pk:
            raise BusinessRuleError("هذا طلبك أنت.")
        if obj.status != SourcingRequest.Status.OPEN:
            raise BusinessRuleError("هذا الطلب لم يعد مفتوحًا للعروض.")
        ser = SourcingOfferSerializer(
            SourcingOffer.objects.filter(request=obj, supplier=supplier).first(), data=request.data,
            context={"request": request},
        )
        ser.is_valid(raise_exception=True)
        ser.save(request=obj, supplier=supplier)
        notify(obj.business.owner, Notification.Kind.SOURCING, "وصلك عرض توريد",
               f"{supplier.name} قدّم عرضًا على: {obj.title}", "sourcing", obj.pk)
        return self._show(obj.pk)

    @action(detail=True, methods=["post"])
    def accept(self, request, pk=None):
        ser = AcceptSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        self.get_object()
        with transaction.atomic():
            obj = SourcingRequest.objects.select_for_update().get(pk=pk)
            if obj.business.owner_id != request.user.pk:
                raise BusinessRuleError("صاحب الطلب فقط يقبل العروض.", "forbidden")
            if obj.status != SourcingRequest.Status.OPEN:
                raise BusinessRuleError("هذا الطلب لم يعد مفتوحًا.")
            chosen = obj.offers.select_related("supplier__owner").filter(pk=ser.validated_data["offer"]).first()
            if chosen is None:
                raise BusinessRuleError("العرض غير موجود.")
            order = create_sourced_purchase_order(
                request.user, obj, chosen, fulfillment=ser.validated_data["fulfillment"],
                address_id=ser.validated_data.get("address_id"),
            )
            chosen.is_accepted, chosen.purchase_order = True, order
            chosen.save(update_fields=["is_accepted", "purchase_order"])
            obj.status = SourcingRequest.Status.AGREED
            obj.save(update_fields=["status"])
        return self._show(obj.pk)

    @action(detail=True, methods=["post"])
    def close(self, request, pk=None):
        obj = self.get_object()
        if obj.business.owner_id != request.user.pk:
            raise BusinessRuleError("صاحب الطلب فقط يغلقه.", "forbidden")
        if obj.status == SourcingRequest.Status.OPEN:
            obj.status = SourcingRequest.Status.CLOSED
            obj.save(update_fields=["status"])
        return self._show(obj.pk)
