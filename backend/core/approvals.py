"""Join requests (business / supplier) and work licenses: submitted by users, decided by administrators."""
from django.core import signing
from django.http import Http404
from django.urls import reverse
from django.utils import timezone
from rest_framework import mixins, permissions, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from catalog.models import ProfileStatus
from notifications.models import Notification
from notifications.service import notify

from .audit import audit
from .images import prepare_image
from .media import media_response
from .models import License, StoredFile
from .permissions import IsPlatformAdmin
from .validators import validate_image_file

LINK_SALT = "license-image"
LINK_SECONDS = 15 * 60


def notify_admins(title, body, kind=Notification.Kind.APPROVAL, ref_type="admin_requests", ref_id=None):
    from accounts.models import User

    for admin in User.objects.filter(is_staff=True, is_active=True):
        notify(admin, kind, title, body, ref_type, ref_id)


def submit_for_approval(profile, kind):
    """A new (or corrected) profile waits for the administrator."""
    profile.status = ProfileStatus.PENDING
    profile.review_note = ""
    profile.save(update_fields=["status", "review_note"])
    label = "صاحب عمل" if kind == "business" else "مورّد"
    notify_admins(f"طلب انضمام جديد: {label}", f"«{profile.name}» بانتظار موافقتك.")


def decide_profile(profile, kind, status, note, actor):
    profile.status = status
    profile.review_note = note[:500]
    profile.reviewed_at = timezone.now()
    profile.save(update_fields=["status", "review_note", "reviewed_at"])
    audit(actor, f"set_{kind}_status", profile, status=status, reason=note[:500])
    title = {
        ProfileStatus.ACTIVE: "تمت الموافقة على طلبك",
        ProfileStatus.REJECTED: "لم تتم الموافقة على طلبك",
        ProfileStatus.SUSPENDED: "تم إيقاف ملفك",
    }[status]
    notify(profile.owner, Notification.Kind.APPROVAL, title, f"«{profile.name}» {note}".strip(), f"{kind}_profile", profile.pk)


class LicenseSerializer(serializers.ModelSerializer):
    image = serializers.ImageField(write_only=True, validators=[validate_image_file])
    image_url = serializers.SerializerMethodField()
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    role_display = serializers.CharField(source="get_role_display", read_only=True)

    class Meta:
        model = License
        fields = [
            "id", "role", "role_display", "number", "issuer", "expires_on", "image", "image_url", "status",
            "status_display", "admin_note", "reviewed_at", "created_at",
        ]
        read_only_fields = ["status", "admin_note", "reviewed_at", "created_at"]

    def get_image_url(self, obj):
        """Temporary private link (15 minutes), given only to the owner and administrators."""
        path = reverse("license-image", args=[signing.dumps(obj.pk, salt=LINK_SALT)])
        request = self.context.get("request")
        return request.build_absolute_uri(path) if request else path

    def validate_expires_on(self, value):
        if value and value < timezone.localdate():
            raise serializers.ValidationError("هذه الرخصة منتهية الصلاحية.")
        return value

    def validate(self, attrs):
        user = self.context["request"].user
        if getattr(user, f"{attrs['role']}_profile", None) is None:
            raise serializers.ValidationError("أنشئ ملفك أولًا ثم ارفع الرخصة.")
        if License.objects.filter(user=user, role=attrs["role"], status=License.Status.PENDING).exists():
            raise serializers.ValidationError("لديك رخصة قيد الفحص. انتظر قرار الإدارة.")
        return attrs


class MyLicenseViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet):
    serializer_class = LicenseSerializer
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]
    pagination_class = None

    def get_queryset(self):
        return License.objects.filter(user=self.request.user)

    def perform_create(self, serializer):
        image = prepare_image(serializer.validated_data.pop("image"))
        lic = serializer.save(user=self.request.user, image=image)
        notify_admins("رخصة جديدة بانتظار الفحص", f"{self.request.user.full_name}: رخصة رقم {lic.number}")


def license_image(request, token):
    """Opens a license photo from its temporary signed link."""
    try:
        pk = signing.loads(token, salt=LINK_SALT, max_age=LINK_SECONDS)
    except signing.BadSignature:
        raise Http404
    lic = License.objects.filter(pk=pk).first()
    if lic is None:
        raise Http404
    stored = StoredFile.objects.filter(name=lic.image.name).first()
    if stored is None:  # file storage on disk (local development)
        from django.http import FileResponse

        return FileResponse(lic.image.open("rb"), content_type="image/jpeg")
    response = media_response(stored)
    response["Cache-Control"] = "private, no-store"
    return response


class AdminLicenseSerializer(LicenseSerializer):
    owner_name = serializers.CharField(source="user.full_name", read_only=True)
    owner_email = serializers.CharField(source="user.email", read_only=True)
    profile_name = serializers.SerializerMethodField()

    class Meta(LicenseSerializer.Meta):
        fields = LicenseSerializer.Meta.fields + ["owner_name", "owner_email", "profile_name"]

    def get_profile_name(self, obj):
        profile = getattr(obj.user, f"{obj.role}_profile", None)
        return profile.name if profile else None


class AdminLicenseViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = AdminLicenseSerializer
    permission_classes = [IsPlatformAdmin]
    parser_classes = [JSONParser]

    def get_queryset(self):
        qs = License.objects.select_related("user", "user__business_profile", "user__supplier_profile")
        st = self.request.query_params.get("status")
        return qs.filter(status=st) if st else qs

    @action(detail=True, methods=["post"])
    def decide(self, request, pk=None):
        lic = self.get_object()
        status = request.data.get("status")
        note = str(request.data.get("note", "")).strip()[:500]
        if status not in (License.Status.APPROVED, License.Status.REJECTED):
            raise ValidationError({"status": "القرار يجب أن يكون approved أو rejected."})
        if status == License.Status.REJECTED and not note:
            raise ValidationError({"detail": "اكتب سبب رفض الرخصة ليعرف صاحبها ما المطلوب."})
        lic.status, lic.admin_note = status, note
        lic.reviewed_by, lic.reviewed_at = request.user, timezone.now()
        lic.save(update_fields=["status", "admin_note", "reviewed_by", "reviewed_at"])
        profile = getattr(lic.user, f"{lic.role}_profile", None)
        if profile is not None:
            latest = License.objects.filter(user=lic.user, role=lic.role, status=License.Status.APPROVED).first()
            profile.license_verified = latest is not None
            profile.license_expires_on = latest.expires_on if latest else None
            profile.save(update_fields=["license_verified", "license_expires_on"])
        audit(request.user, "decide_license", lic, status=status, note=note)
        title = "تم اعتماد رخصتك" if status == License.Status.APPROVED else "لم تُعتمد رخصتك"
        notify(lic.user, Notification.Kind.APPROVAL, title, f"رخصة رقم {lic.number}. {note}".strip(), f"{lic.role}_profile")
        return Response(self.get_serializer(lic).data)
