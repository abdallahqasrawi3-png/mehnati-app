"""Tests for the «التعديل على مهنتي» requests: approvals, licenses, ratings in search, comparison of three,
order steps, payment record, discussions, sourcing, sale points and product protection."""
import io
from datetime import timedelta
from decimal import Decimal

from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone
from PIL import Image

from catalog.models import BusinessProfile, Category, Offer, SalePoint
from core.models import AuditLog, License, StoredFile
from core.testutils import World, client_for, png_upload
from notifications.models import Notification
from orders import service
from orders.models import PurchaseOrder, SalesOrder
from reviews.models import Review
from suppliers.models import SupplierProfile


def photo_with_gps():
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"
    exif.get_ifd(0x8825)[1] = "N"
    buf = io.BytesIO()
    Image.new("RGB", (3000, 2000), (20, 120, 60)).save(buf, "JPEG", exif=exif)
    return SimpleUploadedFile("home.jpg", buf.getvalue(), content_type="image/jpeg")


class ApprovalTests(TestCase):
    def setUp(self):
        self.w = World()

    def join_business(self, user):
        return client_for(user).post("/api/my/business/", {
            "name": "مطبخ جديد", "category": self.w.cat_food.pk, "city": self.w.nablus.pk,
        }, format="json")

    def test_new_business_waits_for_admin_then_opens(self):
        with self.captureOnCommitCallbacks(execute=True):
            r = self.join_business(self.w.customer)
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.data["status"], "pending")
        pid = r.data["id"]
        self.assertTrue(Notification.objects.filter(user=self.w.admin, kind="approval").exists())
        self.w.customer.refresh_from_db()
        c = client_for(self.w.customer)
        offer = {"title": "كعك بالتمر", "category": self.w.cat_food.pk, "offer_type": "service", "price": "10"}
        r = c.post("/api/my/offers/", offer, format="json")
        self.assertEqual(r.status_code, 403)
        self.assertIn("موافقة", r.data["detail"])
        self.assertEqual(client_for().get(f"/api/businesses/{pid}/").status_code, 404)

        url = f"/api/admin/profiles/business/{pid}/"
        self.assertEqual(c.post(url, {"status": "active"}, format="json").status_code, 403)  # no self-approval
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(client_for(self.w.admin).post(url, {"status": "active"}, format="json").status_code, 200)
        self.assertTrue(Notification.objects.filter(user=self.w.customer, kind="approval").exists())
        fresh = type(self.w.customer).objects.get(pk=self.w.customer.pk)
        self.assertEqual(client_for(fresh).post("/api/my/offers/", offer, format="json").status_code, 201)

    def test_status_cannot_be_set_by_the_applicant(self):
        r = client_for(self.w.customer).post("/api/my/business/", {
            "name": "مشروع", "category": self.w.cat_food.pk, "city": self.w.nablus.pk, "status": "active",
            "is_licensed": True, "license_verified": True,
        }, format="json")
        bp = BusinessProfile.objects.get(pk=r.data["id"])
        self.assertEqual((bp.status, bp.license_verified), ("pending", False))

    def test_rejection_needs_reason_and_edit_resubmits(self):
        r = client_for(self.w.customer).post("/api/my/supplier/", {"name": "مورد", "city": self.w.nablus.pk}, format="json")
        self.assertEqual(r.data["status"], "pending")
        url = f"/api/admin/profiles/supplier/{r.data['id']}/"
        admin = client_for(self.w.admin)
        self.assertEqual(admin.post(url, {"status": "rejected"}, format="json").status_code, 400)
        self.assertEqual(admin.post(url, {"status": "rejected", "reason": "الاسم غير واضح"}, format="json").status_code, 200)
        user = type(self.w.customer).objects.get(pk=self.w.customer.pk)
        self.assertEqual(client_for(user).get("/api/my/supplier/").data["review_note"], "الاسم غير واضح")
        r = client_for(user).patch("/api/my/supplier/", {"name": "مورد الخيوط"}, format="json")
        self.assertEqual(r.data["status"], "pending")

    def test_editing_an_active_profile_keeps_it_active(self):
        r = client_for(self.w.owner).patch("/api/my/business/", {"description": "جديد"}, format="json")
        self.assertEqual(r.data["status"], "active")

    def test_pending_filter_and_me_status(self):
        self.join_business(self.w.customer)
        rows = client_for(self.w.admin).get("/api/admin/profiles/profiles/", {"status": "pending"}).data
        self.assertEqual([x["name"] for x in rows], ["مطبخ جديد"])
        user = type(self.w.customer).objects.get(pk=self.w.customer.pk)
        self.assertEqual(client_for(user).get("/api/auth/me/").data["business_status"], "pending")

    def test_role_answer_is_saved_and_gives_no_rights(self):
        c = client_for(self.w.customer)
        self.assertEqual(c.get("/api/auth/me/").data["active_role"], "")
        self.assertEqual(c.patch("/api/auth/me/", {"active_role": "supplier"}, format="json").data["active_role"], "supplier")
        self.assertEqual(c.patch("/api/auth/me/", {"active_role": "admin"}, format="json").status_code, 400)
        self.assertEqual(c.get("/api/my/materials/").status_code, 403)


class LicenseTests(TestCase):
    def setUp(self):
        self.w = World()

    def upload(self, user, **extra):
        return client_for(user).post("/api/my/licenses/", {
            "role": "business", "number": "123", "issuer": "بلدية جنين", "image": png_upload(), **extra,
        }, format="multipart")

    def test_upload_review_and_public_badge(self):
        r = self.upload(self.w.owner)
        self.assertEqual(r.status_code, 201, r.content)
        lid = r.data["id"]
        self.assertEqual(self.upload(self.w.owner).status_code, 400)  # one pending license at a time
        self.assertFalse(client_for().get(f"/api/businesses/{self.w.business.pk}/").data["is_licensed"])
        url = f"/api/admin/licenses/{lid}/decide/"
        self.assertEqual(client_for(self.w.owner).post(url, {"status": "approved"}, format="json").status_code, 403)
        self.assertEqual(client_for(self.w.admin).post(url, {"status": "rejected"}, format="json").status_code, 400)
        self.assertEqual(client_for(self.w.admin).post(url, {"status": "approved"}, format="json").status_code, 200)
        self.assertTrue(client_for().get(f"/api/businesses/{self.w.business.pk}/").data["is_licensed"])
        self.assertTrue(AuditLog.objects.filter(action="decide_license").exists())
        # An expired license loses the badge by itself
        BusinessProfile.objects.filter(pk=self.w.business.pk).update(license_expires_on=timezone.localdate() - timedelta(days=1))
        self.assertFalse(client_for().get(f"/api/businesses/{self.w.business.pk}/").data["is_licensed"])

    def test_license_photo_is_private(self):
        r = self.upload(self.w.owner)
        lic = License.objects.get(pk=r.data["id"])
        self.assertEqual(client_for().get(f"/media/{lic.image.name}").status_code, 404)
        self.assertEqual(client_for().get(f"/media/x/../{lic.image.name}").status_code, 404)
        self.assertEqual(client_for().get(r.data["image_url"]).status_code, 200)  # temporary signed link
        self.assertEqual(client_for().get("/api/license-image/forged/").status_code, 404)
        self.assertEqual(client_for(self.w.owner2).get("/api/my/licenses/").data, [])
        self.assertEqual(client_for(self.w.owner2).get("/api/admin/licenses/").status_code, 403)

    def test_expired_and_profileless_licenses_are_refused(self):
        self.assertEqual(self.upload(self.w.owner, expires_on="2020-01-01").status_code, 400)
        self.assertEqual(self.upload(self.w.customer).status_code, 400)


class PhotoTests(TestCase):
    def setUp(self):
        self.w = World()

    def test_photos_lose_gps_shrink_and_stay_in_the_database(self):
        c = client_for(self.w.owner)
        url = f"/api/my/offers/{self.w.ready.pk}/images/"
        ids = [c.post(url, {"image": photo_with_gps()}, format="multipart").data["id"] for _ in range(3)]
        offer = client_for().get(f"/api/offers/{self.w.ready.pk}/").data
        self.assertEqual([i["id"] for i in offer["images"]], ids)
        path = offer["images"][0]["image"].split("testserver")[1]
        r = client_for().get(path)
        self.assertEqual(r.status_code, 200)
        img = Image.open(io.BytesIO(r.content))
        self.assertEqual(max(img.size), 1600)
        self.assertEqual(len(img.getexif()), 0)
        self.assertEqual(StoredFile.objects.count(), 3)
        # choose the photo shown first
        self.assertEqual(client_for(self.w.owner2).post(f"{url}{ids[2]}/cover/").status_code, 404)
        self.assertEqual(c.post(f"{url}{ids[2]}/cover/").status_code, 200)
        offer = client_for().get(f"/api/offers/{self.w.ready.pk}/").data
        self.assertEqual([i["id"] for i in offer["images"]], [ids[2], ids[0], ids[1]])
        c.delete(f"{url}{ids[0]}/")
        self.assertEqual(StoredFile.objects.count(), 2)


class ProtectionTests(TestCase):
    def setUp(self):
        self.w = World()

    def test_visitors_cannot_page_through_the_whole_catalogue(self):
        Offer.objects.bulk_create([
            Offer(business=self.w.business, title=f"منتج {i}", category=self.w.cat_emb, price=1, offer_type="service")
            for i in range(130)
        ])
        visitor = client_for()
        self.assertIsNone(visitor.get("/api/offers/", {"page": 5}).data["next"])
        self.assertEqual(visitor.get("/api/offers/", {"page": 6}).status_code, 401)
        self.assertEqual(visitor.get("/api/offers/", {"page": "last"}).status_code, 401)
        self.assertEqual(client_for(self.w.customer).get("/api/offers/", {"page": 6}).status_code, 200)

    def test_public_product_has_no_private_fields(self):
        text = client_for().get("/api/offers/").content.decode()
        for secret in ("unit_cost", "stock_quantity", "owner@t.test", "0591111111", "owner"):
            self.assertNotIn(secret, text)

    def test_product_database_is_for_admins(self):
        for user in (None, self.w.customer, self.w.owner):
            self.assertIn(client_for(user).get("/api/admin/products/").status_code, (401, 403))
        admin = client_for(self.w.admin)
        data = admin.get("/api/admin/products/", {"q": "معمول"}).data
        self.assertEqual([x["title"] for x in data["results"]], ["معمول بالتمر"])
        self.assertEqual(data["results"][0]["owner"], "owner2@t.test")
        admin.post("/api/admin/products/", {"kind": "offer", "id": self.w.food.pk, "is_available": False}, format="json")
        self.w.food.refresh_from_db()
        self.assertFalse(self.w.food.is_available)


class RatingAndCompareTests(TestCase):
    def setUp(self):
        self.w = World()

    def complete_order(self, customer, offer):
        order = service.create_sales_order(customer, items=[{"offer_id": offer.pk, "quantity": 1}], fulfillment="pickup")
        for st in ["accepted", "preparing", "ready", "completed"]:
            service.transition_sales_order(offer.business.owner, order.pk, st)
        return order

    def test_rating_from_the_search_page(self):
        url = f"/api/offers/{self.w.ready.pk}/ratings/"
        self.assertIsNone(client_for().get(url).data["rateable_order"])
        c = client_for(self.w.customer)
        self.assertIsNone(c.get(url).data["rateable_order"])  # never bought: cannot rate
        order = self.complete_order(self.w.customer, self.w.ready)
        self.assertEqual(c.get(url).data["rateable_order"], order.pk)
        self.assertEqual(c.post("/api/reviews/", {"order": order.pk, "rating": 4}, format="json").status_code, 201)
        data = c.get(url).data
        self.assertIsNone(data["rateable_order"])
        self.assertEqual(data["my_review"]["rating"], 4)
        self.assertEqual(data["distribution"][1], {"stars": 4, "count": 1})
        found = client_for().get("/api/offers/", {"q": "طارة"}).data["results"][0]
        self.assertEqual((found["business"]["rating_avg"], found["business"]["rating_count"]), ("4.00", 1))

    def test_competitors_are_other_shops_best_rated_first(self):
        a = Offer.objects.create(business=self.w.business2, title="طارة سلمى", category=self.w.cat_emb, price=50, offer_type="service")
        Offer.objects.create(business=self.w.business2, title="طارة ثانية", category=self.w.cat_emb, price=70, offer_type="service")
        rivals = client_for().get(f"/api/offers/{self.w.ready.pk}/ratings/").data["competitors"]
        self.assertEqual([r["id"] for r in rivals], [a.pk])  # one per shop, never the shop itself

    def test_compare_takes_three_in_the_chosen_order(self):
        extra = Offer.objects.create(business=self.w.business2, title="رابع", category=self.w.cat_food, price=5, offer_type="service")
        ids = [self.w.food.pk, self.w.ready.pk, self.w.custom.pk, extra.pk]
        r = client_for().get("/api/offers/compare/", {"ids": ",".join(map(str, ids))})
        self.assertEqual([o["id"] for o in r.data["offers"]], ids[:3])
        self.assertEqual(client_for().get("/api/offers/compare/", {"ids": str(ids[0])}).status_code, 400)


class OrderProgressTests(TestCase):
    def setUp(self):
        self.w = World()
        self.order = service.create_sales_order(
            self.w.customer, items=[{"offer_id": self.w.ready.pk, "quantity": 1}], fulfillment="pickup"
        )
        self.url = f"/api/sales-orders/{self.order.pk}/"
        self.buyer, self.seller = client_for(self.w.customer), client_for(self.w.owner)

    def action(self, c):
        a = c.get(self.url).data["my_action"]
        return a and a["key"]

    def move(self, c, status):
        return c.post(f"{self.url}transition/", {"status": status}, format="json").status_code

    def test_each_side_sees_its_next_action(self):
        self.assertEqual((self.action(self.seller), self.action(self.buyer)), ("accept", None))
        self.assertEqual(self.buyer.post(f"{self.url}payment/").status_code, 400)  # not accepted yet
        self.move(self.seller, "accepted")
        self.assertEqual(self.action(self.seller), "prepare")
        self.move(self.seller, "preparing")
        self.assertEqual(self.move(self.buyer, "completed"), 400)  # too early to receive
        self.move(self.seller, "ready")
        self.assertEqual((self.action(self.seller), self.action(self.buyer)), ("deliver", "receive"))
        self.assertEqual(self.move(self.buyer, "completed"), 200)  # the buyer confirms receiving
        self.assertEqual(self.action(self.buyer), "pay")
        self.assertEqual(self.buyer.post(f"{self.url}payment/").status_code, 200)
        self.assertEqual(self.buyer.post(f"{self.url}payment/").status_code, 400)
        self.assertEqual((self.action(self.seller), self.action(self.buyer)), ("confirm_payment", "review"))
        self.assertEqual(client_for(self.w.customer).get("/api/my/tasks/").data["tasks"][0]["action"], "review")
        self.seller.post(f"{self.url}payment/")
        self.buyer.post("/api/reviews/", {"order": self.order.pk, "rating": 5}, format="json")
        data = self.buyer.get(self.url).data
        self.assertIsNone(data["my_action"])
        self.assertTrue(all(s["done"] for side in data["steps"].values() for s in side))
        self.assertEqual([s["label"] for s in data["steps"]["buyer"]], ["تأكيد", "دفع", "استلام", "تقييم"])

    def test_tasks_are_personal(self):
        self.assertEqual(self.seller.get("/api/my/tasks/").data["count"], 1)
        self.assertEqual(self.buyer.get("/api/my/tasks/").data["count"], 0)
        self.assertEqual(client_for(self.w.owner2).get("/api/my/tasks/").data["count"], 0)

    def test_discussion_is_private_and_reaches_the_report(self):
        url = f"{self.url}messages/"
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.buyer.post(url, {"text": "ممكن اللون أخضر؟"}, format="json").status_code, 201)
        self.assertTrue(Notification.objects.filter(user=self.w.owner, kind="message").exists())
        self.assertEqual(self.buyer.post(url, {"text": "   "}, format="json").status_code, 400)
        self.assertEqual(client_for(self.w.owner2).get(url).status_code, 404)
        self.assertEqual(client_for(self.w.owner2).post(url, {"text": "x"}, format="json").status_code, 404)
        self.move(self.seller, "accepted")
        talk = self.seller.get("/api/reports/business/").data["collaboration"]
        self.assertEqual((talk["orders"], talk["agreement_rate"], talk["unanswered_discussions"]), (1, 100, 1))
        self.assertEqual(talk["discussions"][0]["last_text"], "ممكن اللون أخضر؟")
        self.seller.post(url, {"text": "أكيد"}, format="json")
        self.assertEqual(self.seller.get("/api/reports/business/").data["collaboration"]["unanswered_discussions"], 0)
        self.assertEqual([m["is_mine"] for m in self.buyer.get(url).data], [True, False])


class SourcingTests(TestCase):
    def setUp(self):
        self.w = World()
        SupplierProfile.objects.filter(pk=self.w.supplier.pk).update(supplier_type="intermediary")
        self.owner, self.sup = client_for(self.w.owner), client_for(self.w.supplier_user)

    def ask(self):
        with self.captureOnCommitCallbacks(execute=True):
            r = self.owner.post("/api/sourcing/", {"title": "قماش كتان أبيض", "quantity": "10", "unit": "meter"}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        return r.data["id"]

    def test_intermediary_links_original_supplier_with_business(self):
        rid = self.ask()
        self.assertTrue(Notification.objects.filter(user=self.w.supplier_user, kind="sourcing").exists())
        r = self.sup.post(f"/api/sourcing/{rid}/offer/", {
            "unit_price": "12.50", "delivery_days": 3, "origin_name": "مصنع النسيج",
        }, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        offer = self.owner.get(f"/api/sourcing/{rid}/").data["offers"][0]
        self.assertEqual((offer["origin_name"], str(offer["total"])), ("مصنع النسيج", "125.00"))
        self.assertIn(self.sup.post(f"/api/sourcing/{rid}/accept/", {"offer": offer["id"]}, format="json").status_code, (403,))
        r = self.owner.post(f"/api/sourcing/{rid}/accept/", {"offer": offer["id"]}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.data["status"], "agreed")
        po = PurchaseOrder.objects.get(pk=r.data["offers"][0]["purchase_order"])
        self.assertEqual((po.status, po.subtotal, po.supplier_id), ("accepted", Decimal("125.00"), self.w.supplier.pk))
        self.assertEqual(self.owner.post(f"/api/sourcing/{rid}/accept/", {"offer": offer["id"]}, format="json").status_code, 400)
        for st in ["preparing", "shipped"]:
            self.assertEqual(self.sup.post(f"/api/purchase-orders/{po.pk}/transition/", {"status": st}, format="json").status_code, 200)
        self.assertEqual(self.owner.post(f"/api/purchase-orders/{po.pk}/transition/", {"status": "received"}, format="json").status_code, 200)

    def test_suppliers_do_not_see_each_others_offers(self):
        rid = self.ask()
        self.sup.post(f"/api/sourcing/{rid}/offer/", {"unit_price": "9", "delivery_days": 1}, format="json")
        SupplierProfile.objects.create(owner=self.w.owner2, name="منافس", city=self.w.nablus)
        data = client_for(self.w.owner2).get(f"/api/sourcing/{rid}/").data
        self.assertEqual((data["offers"], data["offers_count"]), ([], 1))
        self.assertEqual(client_for(self.w.customer).get(f"/api/sourcing/{rid}/").status_code, 404)
        self.assertEqual(client_for(self.w.customer).post("/api/sourcing/", {"title": "x", "quantity": 1}, format="json").status_code, 403)


class SalePointTests(TestCase):
    def test_owner_manages_points_and_public_sees_running_ones(self):
        w = World()
        c = client_for(w.owner)
        body = {"name": "بازار جنين", "kind": "bazaar", "city": w.nablus.pk, "address": "الساحة العامة"}
        r = c.post("/api/my/sale-points/", body, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        yesterday = (timezone.localdate() - timedelta(days=1)).isoformat()
        c.post("/api/my/sale-points/", {**body, "name": "بازار قديم", "ends_on": yesterday}, format="json")
        self.assertEqual([p["name"] for p in client_for().get("/api/sale-points/").data["results"]], ["بازار جنين"])
        self.assertEqual(client_for(w.owner2).delete(f"/api/my/sale-points/{r.data['id']}/").status_code, 404)
        self.assertEqual(client_for(w.customer).post("/api/my/sale-points/", body, format="json").status_code, 403)
        SalePoint.objects.update(ends_on=None)
        BusinessProfile.objects.filter(pk=w.business.pk).update(status="suspended")
        self.assertEqual(client_for().get("/api/sale-points/").data["count"], 0)


class HistoryTests(TestCase):
    def test_nothing_is_rated_without_a_real_review(self):
        w = World()
        self.assertEqual(Review.objects.count(), 0)
        self.assertEqual(client_for().get(f"/api/offers/{w.ready.pk}/ratings/").data["business"]["rating_count"], 0)
        self.assertEqual(SalesOrder.objects.count(), 0)


class ExtraDemoTests(TestCase):
    def test_sample_shops_are_labelled_repeatable_and_removable(self):
        real = World()
        call_command("seed_reference", stdout=io.StringIO())
        food = Category.objects.get(name="مأكولات منزلية", kind="offer")
        mine = Offer.objects.create(business=real.business, title="كنافة بالجبنة", category=food, price=45, offer_type="service")
        before = Offer.objects.count()
        call_command("seed_extra_demo", stdout=io.StringIO())
        after = Offer.objects.count()
        call_command("seed_extra_demo", stdout=io.StringIO())
        self.assertEqual(Offer.objects.count(), after)
        shops = BusinessProfile.objects.filter(owner__email__endswith="@extra.demo.mehnaty.test")
        self.assertTrue(all("[تجريبي]" in b.name and not b.owner.has_usable_password() for b in shops))
        sheet = client_for().get(f"/api/offers/{mine.pk}/ratings/").data
        rivals = [c for c in sheet["competitors"] if "[تجريبي]" in c["business"]["name"]]
        self.assertEqual(len(rivals), 3)  # three more sweets shops to compare with
        self.assertEqual(Review.objects.count(), 0)
        self.assertTrue(all(len(c["images"]) == 3 for c in rivals))
        call_command("seed_extra_demo", "--remove", stdout=io.StringIO())
        self.assertEqual(Offer.objects.count(), before)
        self.assertEqual(StoredFile.objects.count(), 0)
