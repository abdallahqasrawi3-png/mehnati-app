"""OPTIONAL extra sample data, so that comparison, competitors and sale points have something to show.

Adds invented shops similar to the existing ones: three sweets shops next to «حلويات قرطوس», and enough
shops in the other categories for a three-way comparison. Everything invented is labelled «[تجريبي]», and
the accounts end with @extra.demo.mehnaty.test and have no usable password (nobody can sign in to them).
No reviews or ratings are invented: those come only from customers who completed an order.

    python manage.py seed_extra_demo            create (safe to run again)
    python manage.py seed_extra_demo --remove   delete what this command created
"""
import io
from datetime import timedelta
from decimal import Decimal

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from PIL import Image, ImageOps

from accounts.models import User
from catalog.models import BusinessProfile, Category, Offer, OfferImage, SalePoint
from core.images import prepare_image
from core.models import City
from inventory import service as stock
from suppliers.models import Material, MaterialImage, SupplierProfile

from .seed_demo import CROPS, DEMO_DOMAIN, TAG, demo_image

EXTRA_DOMAIN = "@extra.demo.mehnaty.test"
NOTE = " (منتج وسعر تجريبيان للعرض)"
SWEETS = "حلويات"
#: Existing products that belong in the new «حلويات» category.
SWEET_WORDS = ["حلويات", "كنافة", "بقلاوة", "قلاج", "كلاج", "تشيز كيك", "كيك", "معمول", "كرمل", "علبة شوكولاتة"]
R, M, S = "ready", "made_to_order", "service"

# (title, type, price, unit, days, stock, image, specifications, description)
SHOPS = [
    ("sweets1", "حلويات الياسمين", SWEETS, "المدينة", True, "كنافة وبقلاوة طازجة كل يوم.", [
        ("كنافة ناعمة بالجبنة", R, "48", "للكيلو", 0, 12, "food_plate", "الوزن: 1 كغم. جبنة عكاوي، سمن بلدي. تُقدَّم ساخنة.", "كنافة ناعمة تُحضَّر يوميًا."),
        ("بقلاوة بالفستق", R, "70", "للكيلو", 0, 8, "food_frame", "الوزن: 1 كغم (قرابة 40 قطعة). حشوة فستق، سمن بلدي.", "بقلاوة مشكلة بحشوة الفستق."),
    ], [("محل الياسمين - وسط البلد", "shop", "الشارع الرئيسي، مقابل الدوار", "السبت - الخميس 9 - 9")]),
    ("sweets2", "بيت القطايف والكنافة", SWEETS, "برقين", False, "حلويات شعبية من البيت حسب الطلب.", [
        ("كنافة خشنة بالجبنة", M, "40", "للكيلو", 1, 0, "food_frame", "الوزن: 1 كغم. جبنة بلدية، سمن نباتي.", "تُحضَّر بعد الطلب."),
        ("قلاج بالقشطة", M, "35", "للكيلو", 1, 0, "food_plate", "الوزن: 1 كغم. حشوة قشطة، قطر خفيف.", "قلاج طري بالقشطة."),
    ], [("استلام من البيت", "home", "برقين، قرب المدرسة", "بموعد مسبق")]),
    ("sweets3", "سكر وقرفة", SWEETS, "الزبابدة", True, "حلويات للمناسبات وصواني ضيافة.", [
        ("بقلاوة بالجوز", R, "55", "للكيلو", 0, 10, "food_frame", "الوزن: 1 كغم. حشوة جوز، سمن نباتي.", "بقلاوة بالجوز للضيافة."),
        ("صينية حلويات مشكلة", M, "90", "للصينية", 1, 0, "cupcake", "تكفي 12 شخصًا. كنافة وبقلاوة ومعمول.", "صينية ضيافة جاهزة للتقديم."),
    ], [("محل سكر وقرفة", "shop", "الزبابدة، الشارع العام", "كل يوم 10 - 8"), ("بازار الحلويات البيتية", "bazaar", "ساحة البلدية", "4 - 9 مساءً")]),
    ("embroidery1", "غرزة وحكاية", "تطريز", "المدينة", True, "تطريز فلسطيني على الأثواب والهدايا.", [
        ("شال مطرز يدويًا", M, "120", "للقطعة", 7, 0, "embroidered_cloth", "180 × 70 سم، قطن، غرزة فلاحية.", "شال بتطريز يدوي كامل."),
    ], []),
    ("embroidery2", "خيط الزيتون", "تطريز", "برقين", False, "قطع مطرزة للبيت والمناسبات.", [
        ("طارة مطرزة للحائط", R, "65", "للقطعة", 0, 5, "hoop", "قطر 25 سم، إطار خشبي، خيوط قطنية.", "لوحة مطرزة جاهزة للتعليق."),
    ], []),
    ("sewing1", "مشغل الإبرة الذهبية", "خياطة", "المنطقة الصناعية", False, "تفصيل وتعديل ملابس.", [
        ("تقصير وتعديل ملابس", S, "12", "للقطعة", 2, 0, "sewing", "تقصير، تضييق، تبديل سحاب.", "التسليم خلال يومين."),
    ], []),
    ("sewing2", "خياطة لمسة", "خياطة", "الزبابدة", True, "تفصيل أثواب وستائر.", [
        ("تفصيل ستائر وأغطية", M, "140", "للقطعة", 6, 0, "fabric", "القماش على الزبون، يشمل القياس في البيت.", "ستائر وأغطية حسب المقاس."),
    ], []),
    ("drawing1", "ريشة ولون", "رسم", "المدينة", True, "رسم لوحات وهدايا شخصية.", [
        ("بورتريه مرسوم باليد", M, "80", "للوحة", 5, 0, "flowers_hoop", "A4، أقلام فحم أو ألوان.", "رسم من صورة ترسلها."),
    ], []),
    ("drawing2", "ألوان الحارة", "رسم", "برقين", False, "رسم على الزجاج والخشب.", [
        ("كأس زجاج مرسوم", R, "35", "للقطعة", 0, 9, "tree", "زجاج 300 مل، ألوان ثابتة.", "رسمة أشجار يدوية."),
    ], []),
    ("handmade1", "صنع بإيدي", "أعمال يدوية", "المدينة", True, "سلال وديكور يدوي.", [
        ("سلة قش يدوية", R, "38", "للقطعة", 0, 7, "spools", "قطر 30 سم، قش طبيعي.", "سلة للتقديم أو الديكور."),
    ], []),
    ("gifts1", "صندوق الفرح", "هدايا", "دوار الزايد", True, "علب هدايا جاهزة للمناسبات.", [
        ("صندوق هدية مشكل", R, "75", "للصندوق", 0, 6, "rose_hoop", "شوكولاتة، شمعة، بطاقة مكتوبة.", "صندوق جاهز مع تغليف."),
    ], []),
    ("food1", "طبخة ستي", "مأكولات منزلية", "المدينة", True, "أكل بيتي فلسطيني حسب الطلب.", [
        ("مقلوبة عائلية", M, "90", "للقدر", 1, 0, "pot", "تكفي 6 أشخاص. دجاج، باذنجان، أرز.", "تُطبخ يوم الاستلام."),
    ], []),
    ("beauty1", "عناية الطبيعة", "تجميل", "الزبابدة", True, "صابون وكريمات من زيت الزيتون.", [
        ("صابون زيت الزيتون", R, "12", "للقطعة", 0, 20, "pot", "100 غم، زيت زيتون بلدي.", "صابون يدوي."),
    ], []),
]

# A supplier who links the original supplier with home businesses.
LINKER = ("linker", "جسر التوريد", "أجلب المواد من المستوردين والمصانع لأصحاب المشاريع الصغيرة.", [
    # title, category, unit, price, stock, minimum, image, specifications, original supplier
    ("قماش كتان أبيض", "أقمشة", "meter", "22", "80", "3", "fabric", "عرض 150 سم، كتان مخلوط بالقطن.", "مصنع أقمشة (تجريبي)"),
    ("سمن بلدي", "مكونات طعام", "kg", "55", "25", "1", "food_plate", "عبوة 1 كغم.", "مزرعة ألبان (تجريبية)"),
])


def photos(key):
    """Three sample views made from one sample picture: whole, from the side, and close up."""
    base = Image.open(io.BytesIO(demo_image(key).read())).convert("RGB")
    w, h = base.size
    side = ImageOps.mirror(base).crop((0, 0, int(w * 0.8), h))
    close = base.crop((int(w * 0.22), int(h * 0.22), int(w * 0.78), int(h * 0.78))).resize((w, h))
    for img in (base, side, close):
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=88)
        yield prepare_image(buf, watermark=True)


class Command(BaseCommand):
    help = "Create (or --remove) extra labelled sample shops for comparison."

    def add_arguments(self, parser):
        parser.add_argument("--remove", action="store_true")

    def handle(self, *args, **opts):
        if opts["remove"]:
            return self.remove()
        self.city = City.objects.filter(name="جنين").first()
        if self.city is None:
            raise CommandError("Run seed_reference first.")
        self.areas = {a.name: a for a in self.city.areas.all()}
        with transaction.atomic():
            sweets = self.sweets_category()
            created = sum(self.shop(*row) for row in SHOPS)
            created += self.linker(*LINKER)
            more = self.more_photos()
        self.stdout.write(self.style.SUCCESS(
            f"Created {created} sample shops; added photos to {more} sample products; "
            f"«{sweets.name}» now has {sweets.offer_set.filter(is_deleted=False).count()} products."
        ))

    def remove(self):
        users = User.objects.filter(email__endswith=EXTRA_DOMAIN)
        from orders.models import PurchaseOrder, SalesOrder

        # A sample shop that received a real order is history, not sample data: stop instead of deleting it.
        if SalesOrder.objects.filter(business__owner__in=users).exists() or PurchaseOrder.objects.filter(supplier__owner__in=users).exists():
            raise CommandError("Some sample shops have orders. Nothing was deleted.")
        with transaction.atomic():
            for model, owner in ((OfferImage, "offer__business__owner"), (MaterialImage, "material__supplier__owner")):
                for photo in model.objects.filter(**{f"{owner}__in": users}):
                    photo.image.delete(save=False)
            count = users.count()
            users.delete()
        self.stdout.write(self.style.SUCCESS(f"Removed {count} sample shops."))

    def sweets_category(self):
        """Sweets shops compete with sweets shops, so they get a category of their own."""
        sweets, new = Category.objects.get_or_create(
            name=SWEETS, kind=Category.Kind.OFFER, defaults={"sort_order": 5}
        )
        if new:
            food = Category.objects.filter(name="مأكولات منزلية", kind=Category.Kind.OFFER).first()
            for offer in Offer.objects.filter(category=food, is_deleted=False):
                if any(word in offer.title for word in SWEET_WORDS):
                    Offer.objects.filter(pk=offer.pk).update(category=sweets)
        return sweets

    def account(self, key, name):
        user = User(email=f"{key}{EXTRA_DOMAIN}", full_name=name + TAG, city=self.city)
        user.set_unusable_password()
        user.save()
        return user

    def shop(self, key, name, category, area, delivery, about, offers, points):
        if User.objects.filter(email=f"{key}{EXTRA_DOMAIN}").exists():
            return 0
        owner = self.account(key, name)
        cat = Category.objects.get(name=category, kind=Category.Kind.OFFER)
        profile = BusinessProfile.objects.create(
            owner=owner, name=name + TAG, category=cat, city=self.city, area=self.areas.get(area),
            description=about + " مشروع تجريبي للعرض.", pickup_available=True, delivery_available=delivery,
        )
        for title, kind, price, unit, days, qty, image, specs, text in offers:
            offer = Offer.objects.create(
                business=profile, title=title, category=cat, offer_type=kind, price=Decimal(price), price_unit=unit,
                preparation_days=days, specifications=specs, description=text + NOTE,
            )
            for n, photo in enumerate(photos(image)):
                OfferImage.objects.create(offer=offer, image=photo, sort_order=n)
            if qty:
                stock.adjust(offer, qty, actor=owner, note="كمية تجريبية")
        for title, kind, address, hours in points:
            today = timezone.localdate()
            bazaar = kind == "bazaar"
            SalePoint.objects.create(
                business=profile, name=title + TAG, kind=kind, city=self.city, area=self.areas.get(area), address=address,
                hours=hours, starts_on=today if bazaar else None, ends_on=today + timedelta(days=30) if bazaar else None,
            )
        return 1

    def linker(self, key, name, about, materials):
        if User.objects.filter(email=f"{key}{EXTRA_DOMAIN}").exists():
            return 0
        owner = self.account(key, name)
        supplier = SupplierProfile.objects.create(
            owner=owner, name=name + TAG, description=about + " مورّد تجريبي للعرض.", supplier_type="intermediary",
            city=self.city, pickup_available=True, delivery_available=True, delivery_cost=Decimal("15"), delivery_days=2,
        )
        for title, category, unit, price, qty, minimum, image, specs, origin in materials:
            material = Material.objects.create(
                supplier=supplier, title=title, category=Category.objects.get(name=category, kind=Category.Kind.MATERIAL),
                unit=unit, price=Decimal(price), min_order_quantity=Decimal(minimum), specifications=specs,
                origin_name=origin, preparation_days=1, description="مادة وسعر تجريبيان للعرض",
            )
            for n, photo in enumerate(photos(image)):
                MaterialImage.objects.create(material=material, image=photo, sort_order=n)
            stock.adjust(material, Decimal(qty), actor=owner, note="كمية تجريبية")
        return 1

    def more_photos(self):
        """Give the existing sample products (never real ones) two more views."""
        done = 0
        for offer in Offer.objects.filter(business__owner__email__endswith=DEMO_DOMAIN, is_deleted=False):
            first = list(offer.images.all()[:2])
            if len(first) != 1 or "demo_" not in first[0].image.name:
                continue
            key = first[0].image.name.split("demo_")[1].rsplit(".", 1)[0]
            match = max((k for k in CROPS if key.startswith(k)), key=len, default=None)
            if match is None:
                continue
            for n, photo in enumerate(list(photos(match))[1:], start=1):
                OfferImage.objects.create(offer=offer, image=photo, sort_order=n)
            done += 1
        return done
