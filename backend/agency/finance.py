"""
Financial figures, computed from the agency's own invoices and expenses.

Amounts are never added across currencies: every figure is per currency.
There is no bank or payment-provider connection, so nothing here is a bank
balance: "net recorded" is money marked as received minus money marked as
paid out, as entered by the agency.
"""
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Count, Sum
from django.db.models.functions import TruncMonth
from django.utils import timezone

from .models import Expense, Invoice

ZERO = Decimal('0')


def _fmt(value):
    return f'{(value or ZERO):.2f}'


def month_start(day):
    return day.replace(day=1)


def add_months(day, n):
    month = day.month - 1 + n
    return date(day.year + month // 12, month % 12 + 1, 1)


def _sum_by_currency(queryset, field):
    return {row['currency']: row['total'] or ZERO for row in queryset.values('currency').annotate(total=Sum(field))}


def totals(agency, start, end):
    """Revenue (paid receivables), expenses (expenses + paid payables) and profit
    for paid_on/spent_on in [start, end], per currency."""
    invoices = Invoice.objects.filter(agency=agency, status=Invoice.Status.PAID, paid_on__gte=start, paid_on__lte=end)
    revenue = _sum_by_currency(invoices.filter(direction=Invoice.Direction.RECEIVABLE), 'amount')
    paid_out = _sum_by_currency(invoices.filter(direction=Invoice.Direction.PAYABLE), 'amount')
    spent = _sum_by_currency(Expense.objects.filter(agency=agency, spent_on__gte=start, spent_on__lte=end), 'amount')
    rows = []
    for currency in sorted(set(revenue) | set(paid_out) | set(spent)):
        rev = revenue.get(currency, ZERO)
        exp = paid_out.get(currency, ZERO) + spent.get(currency, ZERO)
        rows.append({'currency': currency, 'revenue': _fmt(rev), 'expenses': _fmt(exp), 'profit': _fmt(rev - exp)})
    return rows


def net_recorded(agency):
    """All-time money recorded in minus money recorded out, per currency."""
    return [
        {'currency': r['currency'], 'amount': r['profit']}
        for r in totals(agency, date(1900, 1, 1), date(9999, 12, 31))
    ]


def open_invoices(agency, today=None):
    """Sent and not yet paid, per direction and currency, with overdue counts."""
    today = today or timezone.localdate()
    sent = Invoice.objects.filter(agency=agency, status=Invoice.Status.SENT)
    result = {}
    for direction in Invoice.Direction.values:
        rows = sent.filter(direction=direction)
        overdue = rows.filter(due_date__lt=today)
        result[direction] = {
            'count': rows.count(),
            'overdue': overdue.count(),
            'amounts': [{'currency': c, 'amount': _fmt(v)} for c, v in sorted(_sum_by_currency(rows, 'amount').items())],
            'overdue_amounts': [
                {'currency': c, 'amount': _fmt(v)} for c, v in sorted(_sum_by_currency(overdue, 'amount').items())
            ],
        }
    return result


def invoice_counts(agency, today=None):
    today = today or timezone.localdate()
    invoices = Invoice.objects.filter(agency=agency)
    counts = {row['status']: row['n'] for row in invoices.values('status').annotate(n=Count('pk'))}
    return {
        'draft': counts.get(Invoice.Status.DRAFT, 0),
        'sent': counts.get(Invoice.Status.SENT, 0),
        'paid': counts.get(Invoice.Status.PAID, 0),
        'overdue': invoices.filter(status=Invoice.Status.SENT, due_date__lt=today).count(),
    }


def main_currency(agency):
    """The currency most of the agency's records use, for single-currency charts."""
    used = {}
    for model, field in ((Invoice, 'currency'), (Expense, 'currency')):
        for row in model.objects.filter(agency=agency).values(field).annotate(n=Count('pk')):
            used[row[field]] = used.get(row[field], 0) + row['n']
    return max(used, key=used.get) if used else 'EUR'


def monthly(agency, months=6, today=None, currency=None):
    """Revenue and expenses per month for the last `months` months, in one currency."""
    today = today or timezone.localdate()
    currency = currency or main_currency(agency)
    first = add_months(month_start(today), -(months - 1))
    paid = Invoice.objects.filter(agency=agency, status=Invoice.Status.PAID, currency=currency, paid_on__gte=first)

    def per_month(qs, date_field):
        return {
            row['m'].strftime('%Y-%m'): row['total']
            for row in qs.annotate(m=TruncMonth(date_field)).values('m').annotate(total=Sum('amount'))
        }

    revenue = per_month(paid.filter(direction=Invoice.Direction.RECEIVABLE), 'paid_on')
    payables = per_month(paid.filter(direction=Invoice.Direction.PAYABLE), 'paid_on')
    spent = per_month(Expense.objects.filter(agency=agency, currency=currency, spent_on__gte=first), 'spent_on')
    rows = []
    for i in range(months):
        key = add_months(first, i).strftime('%Y-%m')
        rev = revenue.get(key) or ZERO
        exp = (payables.get(key) or ZERO) + (spent.get(key) or ZERO)
        rows.append({'month': key, 'revenue': _fmt(rev), 'expenses': _fmt(exp), 'profit': _fmt(rev - exp)})
    return {'currency': currency, 'months': rows}


def this_month(agency, today=None):
    today = today or timezone.localdate()
    return totals(agency, month_start(today), today)


def year_to_date(agency, today=None):
    today = today or timezone.localdate()
    return totals(agency, date(today.year, 1, 1), today)


def previous_month(agency, today=None):
    today = today or timezone.localdate()
    start = add_months(month_start(today), -1)
    return totals(agency, start, month_start(today) - timedelta(days=1))
