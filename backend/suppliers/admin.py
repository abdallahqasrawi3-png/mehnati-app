from django.contrib import admin

from .models import Material, MaterialImage, SourcingOffer, SourcingRequest, SupplierProfile


@admin.register(SupplierProfile)
class SupplierProfileAdmin(admin.ModelAdmin):
    list_display = ["name", "owner", "city", "status", "delivery_available"]
    list_filter = ["status", "city"]
    search_fields = ["name", "owner__email"]


class MaterialImageInline(admin.TabularInline):
    model = MaterialImage
    extra = 0


@admin.register(Material)
class MaterialAdmin(admin.ModelAdmin):
    list_display = ["title", "supplier", "unit", "price", "stock_quantity", "reserved_quantity", "is_available", "is_deleted"]
    list_filter = ["unit", "is_available", "is_deleted", "category"]
    search_fields = ["title", "supplier__name"]
    readonly_fields = ["stock_quantity", "reserved_quantity"]
    inlines = [MaterialImageInline]


class SourcingOfferInline(admin.TabularInline):
    model = SourcingOffer
    extra = 0


@admin.register(SourcingRequest)
class SourcingRequestAdmin(admin.ModelAdmin):
    list_display = ["title", "business", "quantity", "unit", "status", "created_at"]
    list_filter = ["status"]
    search_fields = ["title", "business__name"]
    inlines = [SourcingOfferInline]
