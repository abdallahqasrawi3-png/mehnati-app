"""Allowed order status transitions and who may perform them.

BUYER = customer (sales) or purchasing business owner (purchase)
SELLER = home-business owner (sales) or supplier (purchase)
"""
from .models import Fulfillment, PurchaseOrder, SalesOrder

BUYER = "buyer"
SELLER = "seller"

S = SalesOrder.Status
SALES_TRANSITIONS = {
    S.PENDING: {S.ACCEPTED: {SELLER}, S.REJECTED: {SELLER}, S.CANCELLED: {BUYER, SELLER}},
    S.ACCEPTED: {S.PREPARING: {SELLER}, S.CANCELLED: {SELLER}},
    S.PREPARING: {S.READY: {SELLER}, S.CANCELLED: {SELLER}},
    # Either side may confirm that the goods changed hands.
    S.READY: {S.IN_TRANSIT: {SELLER}, S.COMPLETED: {SELLER, BUYER}, S.CANCELLED: {SELLER}},
    S.IN_TRANSIT: {S.COMPLETED: {SELLER, BUYER}, S.DELIVERY_FAILED: {SELLER}},
    S.DELIVERY_FAILED: {S.IN_TRANSIT: {SELLER}, S.CANCELLED: {SELLER}},
}
SALES_FINAL = {S.COMPLETED, S.REJECTED, S.CANCELLED}
SALES_RELEASE = {S.REJECTED, S.CANCELLED}

P = PurchaseOrder.Status
PURCHASE_TRANSITIONS = {
    P.PENDING: {P.ACCEPTED: {SELLER}, P.REJECTED: {SELLER}, P.CANCELLED: {BUYER, SELLER}},
    P.ACCEPTED: {P.PREPARING: {SELLER}, P.CANCELLED: {SELLER}},
    P.PREPARING: {P.SHIPPED: {SELLER}, P.CANCELLED: {SELLER}},
    P.SHIPPED: {P.RECEIVED: {BUYER}},
}
PURCHASE_FINAL = {P.RECEIVED, P.REJECTED, P.CANCELLED}
PURCHASE_RELEASE = {P.REJECTED, P.CANCELLED}

NEXT_STEP_HINTS = {
    "sales": {
        S.PENDING: "بانتظار قبول صاحب المشروع للطلب.",
        S.ACCEPTED: "قبل صاحب المشروع الطلب وسيبدأ التجهيز.",
        S.PREPARING: "الطلب قيد التجهيز.",
        S.READY: "الطلب جاهز؛ ينتظر الاستلام أو الشحن.",
        S.IN_TRANSIT: "الطلب في الطريق إليك.",
        S.DELIVERY_FAILED: "تعذر التسليم؛ سيعيد صاحب المشروع المحاولة أو يلغي الطلب.",
        S.COMPLETED: "اكتمل الطلب. يمكنك تقييم التجربة.",
        S.REJECTED: "رفض صاحب المشروع الطلب.",
        S.CANCELLED: "أُلغي الطلب.",
    },
    "purchase": {
        P.PENDING: "بانتظار قبول المورد للطلب.",
        P.ACCEPTED: "قبل المورد الطلب.",
        P.PREPARING: "المورد يجهز الطلب.",
        P.SHIPPED: "تم الشحن أو أصبح جاهزًا للاستلام؛ أكّد الاستلام عند وصوله.",
        P.RECEIVED: "تم استلام المواد.",
        P.REJECTED: "رفض المورد الطلب.",
        P.CANCELLED: "أُلغي الطلب.",
    },
}


def allowed_next(order, role):
    """List of statuses the given role may move this order to."""
    if isinstance(order, SalesOrder):
        options = SALES_TRANSITIONS.get(order.status, {})
    else:
        options = PURCHASE_TRANSITIONS.get(order.status, {})
    result = []
    for target, roles in options.items():
        if role not in roles:
            continue
        if isinstance(order, SalesOrder) and order.status == S.READY:
            if target == S.IN_TRANSIT and order.fulfillment != Fulfillment.DELIVERY:
                continue
            if target == S.COMPLETED and order.fulfillment != Fulfillment.PICKUP:
                continue
        result.append(target)
    return result


# ---------------------------------------------------------------- who does what
def order_steps(order):
    """The steps of each side, with what is already done:
    seller: accept, prepare, ship, deliver - buyer: confirm, pay, receive, review."""
    sales = isinstance(order, SalesOrder)
    st = order.status
    stopped = st in (SALES_RELEASE if sales else PURCHASE_RELEASE)
    pickup = order.fulfillment == Fulfillment.PICKUP
    if sales:
        accepted = not stopped and st != S.PENDING
        prepared = st in (S.READY, S.IN_TRANSIT, S.DELIVERY_FAILED, S.COMPLETED)
        shipped = st in (S.IN_TRANSIT, S.COMPLETED) or (pickup and prepared)
        received = st == S.COMPLETED
    else:
        accepted = not stopped and st != P.PENDING
        prepared = shipped = st in (P.SHIPPED, P.RECEIVED)
        received = st == P.RECEIVED
    seller = [
        ("accept", "قبول", accepted), ("prepare", "تجهيز", prepared),
        ("ship", "جاهز للاستلام" if pickup else "شحن", shipped), ("deliver", "تسليم", received),
    ]
    buyer = [
        ("confirm", "تأكيد", True), ("pay", "دفع", bool(order.buyer_paid_at or order.seller_paid_at)),
        ("receive", "استلام", received),
    ]
    if sales:
        buyer.append(("review", "تقييم", hasattr(order, "review")))
    return {
        side: [{"key": k, "label": label, "done": done} for k, label, done in steps]
        for side, steps in (("seller", seller), ("buyer", buyer))
    }


def my_action(order, role):
    """What this side has to do now: {key, label}, or None when waiting for the other side."""
    st = order.status
    pickup = order.fulfillment == Fulfillment.PICKUP
    if isinstance(order, SalesOrder):
        seller = {
            S.PENDING: ("accept", "اقبل الطلب أو ارفضه"),
            S.ACCEPTED: ("prepare", "ابدأ التجهيز"),
            S.PREPARING: ("ready", "أنهِ التجهيز وعلّمه جاهزًا"),
            S.READY: ("deliver", "سلّم الطلب للزبون") if pickup else ("ship", "اشحن الطلب"),
            S.IN_TRANSIT: ("deliver", "أكّد التسليم"),
            S.DELIVERY_FAILED: ("ship", "أعد محاولة التوصيل"),
        }
        buyer = {
            S.READY: ("receive", "استلم طلبك وأكّد الاستلام") if pickup else None,
            S.IN_TRANSIT: ("receive", "أكّد الاستلام عند وصول الطلب"),
        }
        done, can_review = S.COMPLETED, not hasattr(order, "review")
    else:
        seller = {
            P.PENDING: ("accept", "اقبل الطلب أو ارفضه"),
            P.ACCEPTED: ("prepare", "ابدأ التجهيز"),
            P.PREPARING: ("ship", "اشحن المواد أو علّمها جاهزة للاستلام"),
        }
        buyer = {P.SHIPPED: ("receive", "أكّد استلام المواد")}
        done, can_review = P.RECEIVED, False

    step = None
    if role == SELLER:
        step = seller.get(st)
        if st == done and order.buyer_paid_at and not order.seller_paid_at:
            step = ("confirm_payment", "أكّد استلام المبلغ")
    elif role == BUYER:
        step = buyer.get(st)
        if st == done:
            if not (order.buyer_paid_at or order.seller_paid_at):
                step = ("pay", "سجّل أنك دفعت")
            elif can_review:
                step = ("review", "قيّم تجربتك")
    return {"key": step[0], "label": step[1]} if step else None
