"""Protection of the product database against bulk copying.

Visitors can browse, but the catalogue can't be downloaded in one go: list requests are rate limited
per visitor, and deep pages need an account. Prices stay public because customers must see them;
costs, stock totals, owner names, emails and private addresses are never in the public API."""
from rest_framework.exceptions import NotAuthenticated
from rest_framework.pagination import PageNumberPagination
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle

VISITOR_MAX_PAGE = 5


class CatalogAnonThrottle(AnonRateThrottle):
    scope = "catalog_anon"


class CatalogUserThrottle(UserRateThrottle):
    scope = "catalog_user"


class CatalogPagination(PageNumberPagination):
    def paginate_queryset(self, queryset, request, view=None):
        page = request.query_params.get(self.page_query_param, "1")
        if not request.user.is_authenticated and (page == "last" or (page.isdigit() and int(page) > VISITOR_MAX_PAGE)):
            raise NotAuthenticated("سجّل الدخول لتصفح المزيد. نحدّ التصفح بدون حساب لحماية بيانات المنتجات وأصحابها.")
        return super().paginate_queryset(queryset, request, view)

    def get_next_link(self):
        link = super().get_next_link()
        if link and not self.request.user.is_authenticated and self.page.number >= VISITOR_MAX_PAGE:
            return None
        return link


class CatalogProtectionMixin:
    """For public list endpoints of products, materials, businesses and suppliers."""

    pagination_class = CatalogPagination

    def get_throttles(self):
        if self.action == "list":
            return [CatalogAnonThrottle(), CatalogUserThrottle()]
        return super().get_throttles()


class ApiHeadersMiddleware:
    """Ask search engines and archivers not to index the raw API."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path.startswith("/api/"):
            response.setdefault("X-Robots-Tag", "noindex, nofollow, noarchive")
            response.setdefault("Cache-Control", "no-store")
        return response
