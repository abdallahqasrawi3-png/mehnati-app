from django.db.models import Q
from rest_framework import mixins, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from . import service
from .models import PurchaseOrder, SalesOrder
from .workflow import BUYER, SELLER, my_action
from .serializers import (
    DeliveryTermsSerializer,
    OrderMessageSerializer,
    PurchaseOrderCreateSerializer,
    PurchaseOrderListSerializer,
    PurchaseOrderSerializer,
    SalesOrderCreateSerializer,
    SalesOrderListSerializer,
    SalesOrderSerializer,
    TransitionSerializer,
)


class OrderTalkMixin:
    """Discussion and payment record, for sales and purchase orders alike."""

    @action(detail=True, methods=["get", "post"])
    def messages(self, request, pk=None):
        order = self.get_object()  # 404 if not a party to the order
        if request.method == "POST":
            ser = OrderMessageSerializer(data=request.data, context={"request": request})
            ser.is_valid(raise_exception=True)
            message = service.post_message(request.user, order, ser.validated_data["text"])
            return Response(OrderMessageSerializer(message, context={"request": request}).data, status=201)
        rows = order.messages.select_related("sender").order_by("-id")[:200]
        return Response(OrderMessageSerializer(reversed(rows), many=True, context={"request": request}).data)

    @action(detail=True, methods=["post"])
    def payment(self, request, pk=None):
        service.record_payment(request.user, self.get_object())
        return self.retrieve(request, pk=pk)


class SalesOrderViewSet(OrderTalkMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Only the customer and the business owner of an order can see it."""

    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        u = self.request.user
        qs = SalesOrder.objects.filter(Q(customer=u) | Q(business__owner=u)).select_related(
            "business", "customer", "review"
        ).prefetch_related("items", "status_logs__actor")
        role = self.request.query_params.get("role")
        if role == "customer":
            qs = qs.filter(customer=u)
        elif role == "business":
            qs = qs.filter(business__owner=u)
        st = self.request.query_params.get("status")
        if st:
            qs = qs.filter(status__in=st.split(","))
        return qs

    def get_serializer_class(self):
        return SalesOrderListSerializer if self.action == "list" else SalesOrderSerializer

    def create(self, request):
        ser = SalesOrderCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        order = service.create_sales_order(request.user, **ser.validated_data)
        order = self.get_queryset().get(pk=order.pk)
        return Response(SalesOrderSerializer(order, context={"request": request}).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def transition(self, request, pk=None):
        order = self.get_object()  # 404 if not a party to the order
        ser = TransitionSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        service.transition_sales_order(request.user, order.pk, ser.validated_data["status"], ser.validated_data.get("note", ""))
        order = self.get_queryset().get(pk=order.pk)
        return Response(SalesOrderSerializer(order, context={"request": request}).data)

    @action(detail=True, methods=["post"])
    def delivery(self, request, pk=None):
        order = self.get_object()
        ser = DeliveryTermsSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        service.set_delivery_terms(request.user, order, **ser.validated_data)
        order = self.get_queryset().get(pk=order.pk)
        return Response(SalesOrderSerializer(order, context={"request": request}).data)


class PurchaseOrderViewSet(OrderTalkMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Only the purchasing business owner and the supplier can see a purchase order."""

    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        u = self.request.user
        qs = PurchaseOrder.objects.filter(Q(buyer=u) | Q(supplier__owner=u)).select_related(
            "business", "supplier"
        ).prefetch_related("items", "status_logs__actor")
        role = self.request.query_params.get("role")
        if role == "buyer":
            qs = qs.filter(buyer=u)
        elif role == "supplier":
            qs = qs.filter(supplier__owner=u)
        st = self.request.query_params.get("status")
        if st:
            qs = qs.filter(status__in=st.split(","))
        return qs

    def get_serializer_class(self):
        return PurchaseOrderListSerializer if self.action == "list" else PurchaseOrderSerializer

    def create(self, request):
        ser = PurchaseOrderCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        order = service.create_purchase_order(request.user, **ser.validated_data)
        order = self.get_queryset().get(pk=order.pk)
        return Response(PurchaseOrderSerializer(order, context={"request": request}).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def transition(self, request, pk=None):
        order = self.get_object()
        ser = TransitionSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        service.transition_purchase_order(request.user, order.pk, ser.validated_data["status"], ser.validated_data.get("note", ""))
        order = self.get_queryset().get(pk=order.pk)
        return Response(PurchaseOrderSerializer(order, context={"request": request}).data)

    @action(detail=True, methods=["post"])
    def delivery(self, request, pk=None):
        order = self.get_object()
        ser = DeliveryTermsSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        service.set_delivery_terms(request.user, order, **ser.validated_data)
        order = self.get_queryset().get(pk=order.pk)
        return Response(PurchaseOrderSerializer(order, context={"request": request}).data)


class MyTasksView(APIView):
    """What the signed-in user has to do now, across all their orders (as seller and as buyer)."""

    permission_classes = [permissions.IsAuthenticated]
    LIMIT = 30

    def get(self, request):
        u = request.user
        tasks = []

        def collect(kind, role, qs, other):
            for order in qs[:200]:
                todo = my_action(order, role)
                if todo:
                    tasks.append({
                        "kind": kind, "role": role, "id": order.pk, "action": todo["key"], "label": todo["label"],
                        "other": other(order), "status": order.status, "status_display": order.get_status_display(),
                        "total": order.total, "created_at": order.created_at,
                    })

        S, P = SalesOrder.Status, PurchaseOrder.Status
        sales = SalesOrder.objects.exclude(status__in=[S.REJECTED, S.CANCELLED]).select_related(
            "business", "customer", "review"
        )
        purchases = PurchaseOrder.objects.exclude(status__in=[P.REJECTED, P.CANCELLED]).select_related("business", "supplier")
        collect("sales", SELLER, sales.filter(business__owner=u), lambda o: o.customer.full_name)
        collect("purchase", SELLER, purchases.filter(supplier__owner=u), lambda o: o.business.name)
        collect("sales", BUYER, sales.filter(customer=u), lambda o: o.business.name)
        collect("purchase", BUYER, purchases.filter(buyer=u), lambda o: o.supplier.name)
        return Response({"count": len(tasks), "tasks": tasks[: self.LIMIT]})
