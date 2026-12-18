from django.conf import settings
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import mixins, permissions, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from catalog.models import BusinessProfile, Offer
from reviews.models import Review, refresh_business_rating
from suppliers.models import Material, SupplierProfile

from notifications.models import Notification
from notifications.service import notify

from .approvals import decide_profile, notify_admins
from .audit import audit
from .models import AbuseReport, ContactMessage
from .permissions import IsPlatformAdmin

TARGET_MODELS = {
    "review": Review,
    "offer": Offer,
    "business": BusinessProfile,
    "material": Material,
    "supplier": SupplierProfile,
}


def _target_summary(target_type, target_id):
    model = TARGET_MODELS.get(target_type)
    obj = model.objects.filter(pk=target_id).first() if model else None
    if obj is None:
        return None
    if target_type == "review":
        return {"text": obj.comment, "rating": obj.rating, "hidden": obj.is_hidden, "business": obj.business.name}
    if target_type in ("business", "supplier"):
        return {"name": obj.name, "status": obj.status}
    return {"title": obj.title, "deleted": obj.is_deleted, "available": obj.is_available}


class AbuseReportSerializer(serializers.ModelSerializer):
    target_type_display = serializers.CharField(source="get_target_type_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    target = serializers.SerializerMethodField()

    class Meta:
        model = AbuseReport
        fields = [
            "id", "target_type", "target_type_display", "target_id", "reason", "status", "status_display",
            "admin_note", "target", "created_at", "resolved_at",
        ]
        read_only_fields = ["status", "admin_note", "created_at", "resolved_at"]

    def get_target(self, obj):
        return _target_summary(obj.target_type, obj.target_id)

    def validate(self, attrs):
        model = TARGET_MODELS[attrs["target_type"]]
        if not model.objects.filter(pk=attrs["target_id"]).exists():
            raise ValidationError({"target_id": "المحتوى المبلّغ عنه غير موجود."})
        return attrs


class AbuseReportViewSet(mixins.CreateModelMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    """Any signed-in user can report content; users see only their own reports."""

    serializer_class = AbuseReportSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return AbuseReport.objects.filter(reporter=self.request.user)

    def perform_create(self, serializer):
        serializer.save(reporter=self.request.user)


class AdminAbuseReportViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = AbuseReportSerializer
    permission_classes = [IsPlatformAdmin]

    def get_queryset(self):
        qs = AbuseReport.objects.all()
        st = self.request.query_params.get("status")
        if st:
            qs = qs.filter(status=st)
        return qs

    @action(detail=True, methods=["post"])
    def resolve(self, request, pk=None):
        """body: {decision: resolved|dismissed, hide_content: bool, note: str}"""
        report = AbuseReport.objects.get(pk=pk)
        decision = request.data.get("decision")
        if decision not in (AbuseReport.Status.RESOLVED, AbuseReport.Status.DISMISSED):
            raise ValidationError({"decision": "القرار يجب أن يكون resolved أو dismissed."})
        hide = bool(request.data.get("hide_content")) and decision == AbuseReport.Status.RESOLVED
        if hide:
            model = TARGET_MODELS[report.target_type]
            obj = model.objects.filter(pk=report.target_id).first()
            if obj is not None:
                if report.target_type == "review":
                    obj.is_hidden = True
                    obj.save(update_fields=["is_hidden"])
                    refresh_business_rating(obj.business)
                elif report.target_type in ("business", "supplier"):
                    obj.status = "suspended"
                    obj.save(update_fields=["status"])
                else:
                    obj.is_available = False
                    obj.is_deleted = True
                    obj.save(update_fields=["is_available", "is_deleted"])
        report.status = decision
        report.admin_note = str(request.data.get("note", ""))[:1000]
        report.resolved_by = request.user
        report.resolved_at = timezone.now()
        report.save()
        audit(request.user, "resolve_abuse_report", report, decision=decision, hide_content=hide)
        return Response(AbuseReportSerializer(report).data)


class AdminProfileStatusViewSet(viewsets.ViewSet):
    """Approve or reject join requests, and suspend / reactivate business and supplier profiles."""

    permission_classes = [IsPlatformAdmin]

    @action(detail=False, methods=["post"], url_path=r"(?P<kind>business|supplier)/(?P<pid>\d+)")
    def set_status(self, request, kind=None, pid=None):
        model = BusinessProfile if kind == "business" else SupplierProfile
        obj = model.objects.filter(pk=pid).first()
        if obj is None:
            raise ValidationError({"detail": "غير موجود."})
        new = request.data.get("status")
        reason = str(request.data.get("reason", "")).strip()
        if new not in ("active", "suspended", "rejected"):
            raise ValidationError({"status": "active أو rejected أو suspended"})
        if new == "rejected" and not reason:
            raise ValidationError({"detail": "اكتب سبب الرفض ليعرف صاحب الطلب ما المطلوب تعديله."})
        decide_profile(obj, kind, new, reason, request.user)
        return Response({"id": obj.pk, "name": obj.name, "status": obj.status})

    @action(detail=False, methods=["get"], url_path="profiles")
    def profiles(self, request):
        wanted = request.query_params.get("status")
        data = []
        for kind, model in (("business", BusinessProfile), ("supplier", SupplierProfile)):
            qs = model.objects.select_related("owner", "city").order_by("-created_at")
            if wanted:
                qs = qs.filter(status=wanted)
            for p in qs[:200]:
                data.append({
                    "kind": kind, "id": p.pk, "name": p.name, "owner": p.owner.email, "owner_name": p.owner.full_name,
                    "phone": p.owner.phone, "city": p.city.name, "description": p.description, "status": p.status,
                    "status_display": p.get_status_display(), "review_note": p.review_note, "is_licensed": p.is_licensed,
                    "role_detail": p.category.name if kind == "business" else p.get_supplier_type_display(),
                    "created_at": p.created_at,
                })
        return Response(data)


class AdminProductsView(APIView):
    """The full product database (offers and raw materials) with owner, stock and state. Administrators only."""

    permission_classes = [IsPlatformAdmin]
    LIMIT = 100

    def get(self, request):
        q = request.query_params.get("q", "").strip()
        offers = Offer.objects.filter(is_deleted=False).select_related("business__owner", "category")
        materials = Material.objects.filter(is_deleted=False).select_related("supplier__owner", "category")
        if q:
            offers = offers.filter(Q(title__icontains=q) | Q(business__name__icontains=q) | Q(category__name__icontains=q))
            materials = materials.filter(Q(title__icontains=q) | Q(supplier__name__icontains=q) | Q(category__name__icontains=q))
        offers = offers.annotate(photos=Count("images")).order_by("-id")
        materials = materials.annotate(photos=Count("images")).order_by("-id")
        rows = [
            {"kind": kind, "id": x.pk, "title": x.title, "category": x.category.name, "price": x.price,
             "shop": shop.name, "owner": shop.owner.email, "stock": x.stock_quantity, "photos": x.photos,
             "is_available": x.is_available, "updated_at": x.updated_at}
            for kind, qs, attr in (("offer", offers, "business"), ("material", materials, "supplier"))
            for x in qs[: self.LIMIT] for shop in [getattr(x, attr)]
        ]
        return Response({"offers_count": offers.count(), "materials_count": materials.count(), "results": rows})

    def post(self, request):
        """Stop or resume selling one product: {kind, id, is_available}."""
        model = {"offer": Offer, "material": Material}.get(request.data.get("kind"))
        obj = model.objects.filter(pk=request.data.get("id"), is_deleted=False).first() if model else None
        if obj is None:
            raise ValidationError({"detail": "المنتج غير موجود."})
        obj.is_available = bool(request.data.get("is_available"))
        obj.save(update_fields=["is_available", "updated_at"])
        audit(request.user, "set_product_available", obj, is_available=obj.is_available)
        return Response({"id": obj.pk, "is_available": obj.is_available})


# ---------------------------------------------------------------- contact the administrator
class ContactMessageSerializer(serializers.ModelSerializer):
    kind_display = serializers.CharField(source="get_kind_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    email = serializers.CharField(source="user.email", read_only=True, default=None)

    class Meta:
        model = ContactMessage
        fields = [
            "id", "user", "name", "phone", "email", "kind", "kind_display", "order_ref", "message",
            "status", "status_display", "admin_note", "created_at", "resolved_at",
        ]
        read_only_fields = ["user", "status", "admin_note", "created_at", "resolved_at"]

    def validate_message(self, value):
        value = value.strip()
        if len(value) < 10:
            raise serializers.ValidationError("اكتب تفاصيل البلاغ (10 أحرف على الأقل).")
        return value

    def validate_name(self, value):
        value = value.strip()
        if len(value) < 2:
            raise serializers.ValidationError("اكتب اسمك.")
        return value


class ContactAdminView(APIView):
    """Anyone (visitor or signed-in user) can send a report or complaint to the administrator.
    It is saved and the administrators are notified inside the app; they answer from «البلاغات (الشكاوي)».
    GET: the signed-in user's own reports with the administrator's answer."""

    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "contact"

    def get_throttles(self):
        return super().get_throttles() if self.request.method == "POST" else []

    def get(self, request):
        if not request.user.is_authenticated:
            return Response([])
        mine = ContactMessage.objects.filter(user=request.user).exclude(kind=ContactMessage.Kind.PASSWORD)[:30]
        return Response(ContactMessageSerializer(mine, many=True).data)

    def post(self, request):
        ser = ContactMessageSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        user = request.user if request.user.is_authenticated else None
        msg = ser.save(user=user)
        notify_admins(
            f"بلاغ جديد #{msg.pk}: {msg.get_kind_display()}", f"{msg.name}: {msg.message[:150]}",
            Notification.Kind.SYSTEM, "complaint", msg.pk,
        )
        return Response({"id": msg.pk, "detail": f"وصل بلاغك رقم #{msg.pk} إلى الإدارة."}, status=201)


class AdminContactMessageViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = ContactMessageSerializer
    permission_classes = [IsPlatformAdmin]

    def get_queryset(self):
        qs = ContactMessage.objects.select_related("user")
        st = self.request.query_params.get("status")
        kind = self.request.query_params.get("kind")
        if kind == "complaints":  # everything except «forgot password» requests
            qs = qs.exclude(kind=ContactMessage.Kind.PASSWORD)
        elif kind:
            qs = qs.filter(kind=kind)
        return qs.filter(status=st) if st else qs

    @action(detail=True, methods=["post"])
    def resolve(self, request, pk=None):
        msg = ContactMessage.objects.get(pk=pk)
        msg.status = ContactMessage.Status.RESOLVED
        msg.admin_note = str(request.data.get("note", ""))[:1000]
        msg.resolved_at = timezone.now()
        msg.save(update_fields=["status", "admin_note", "resolved_at"])
        audit(request.user, "resolve_contact_message", msg)
        if msg.user_id and msg.kind != ContactMessage.Kind.PASSWORD:
            notify(msg.user, Notification.Kind.SYSTEM, f"ردّت الإدارة على بلاغك #{msg.pk}",
                   msg.admin_note or "تمت معالجة بلاغك.", "complaint", msg.pk)
        return Response(ContactMessageSerializer(msg).data)
