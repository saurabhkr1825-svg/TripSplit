import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeftRight, Compass, Pencil, Plus, Receipt, Scale, Search, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ExpenseCategory } from '../types';
import { formatCurrency, getExpenseAmountInCurrency } from '../utils/currency';
import { getMemberById } from '../utils/settlements';
import { Avatar } from '../components/ui/Avatar';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, WorkspaceErrorState } from '../components/ui/EmptyState';
import { ExpensesPageSkeleton } from '../components/ui/Skeleton';
import { BalancesAndSettlements } from '../components/expenses/BalancesAndSettlements';

export const ExpensesPage: React.FC<{
  view?: 'all' | 'balances' | 'settlement';
}> = ({ view = 'all' }) => {
  const navigate = useNavigate();
  const {
    trips,
    expenses,
    members,
    dataLoading,
    isSyncing,
    workspaceError,
    refreshWorkspace,
    openQuickExpense,
    deleteExpense,
    showConfirm,
    setActiveNav,
    setCreateTripModalOpen,
    canCurrentUserEditExpense,
  } = useApp();

  const [selectedTripId, setSelectedTripId] = useState<string>(
    trips[0]?.id ?? ''
  );
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | 'all'>(
    'all'
  );
  const [search, setSearch] = useState('');

  if ((dataLoading || isSyncing) && trips.length === 0) {
    return <ExpensesPageSkeleton />;
  }

  if (workspaceError && trips.length === 0) {
    return (
      <WorkspaceErrorState
        title="Unable to load expenses"
        message={workspaceError}
        onRetry={() => void refreshWorkspace()}
        retrying={dataLoading}
      />
    );
  }

  const activeTrip = trips.find((t) => t.id === selectedTripId) ?? trips[0];
  const tripExpenses = activeTrip
    ? expenses.filter((e) => e.tripId === activeTrip.id)
    : [];

  const filteredExpenses = tripExpenses.filter((e) => {
    const matchesCat =
      categoryFilter === 'all' || e.category === categoryFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      e.title.toLowerCase().includes(q) ||
      (e.notes?.toLowerCase().includes(q) ?? false);
    return matchesCat && matchesSearch;
  });

  const headerMeta =
    view === 'balances'
      ? {
          title: 'Member Balances',
          subtitle:
            'Inspect paid vs consumed totals and net positions for every traveler across each trip.',
        }
      : view === 'settlement'
      ? {
          title: 'Settlement Plan & History',
          subtitle:
            'Review minimum-transaction transfers, confirm pending payments, or record settlements.',
        }
      : {
          title: 'Expenses & Settlement Engine',
          subtitle:
            'Split bills equally or custom-wise, inspect individual balances, and settle up in fewest transfers.',
        };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F172A] tracking-tight">
            {headerMeta.title}
          </h2>
          <p className="text-sm text-[#64748B] mt-0.5">
            {headerMeta.subtitle}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {view !== 'settlement' && (
            <Button
              variant="secondary"
              onClick={() => setActiveNav('settlement')}
            >
              Settlement Plan
            </Button>
          )}
          {view !== 'balances' && (
            <Button
              variant="secondary"
              onClick={() => setActiveNav('balances')}
            >
              View Balances
            </Button>
          )}
          {activeTrip ? (
            <Button
              variant="coral"
              onClick={() => openQuickExpense({ tripId: activeTrip.id })}
            >
              <Plus className="h-4 w-4" />
              Add Expense
            </Button>
          ) : (
            <Button
              variant="primary"
              onClick={() => setCreateTripModalOpen(true)}
            >
              <Compass className="h-4 w-4" />
              Create New Trip
            </Button>
          )}
        </div>
      </div>

      {trips.length === 0 ? (
        <EmptyState
          icon={
            view === 'balances' ? (
              <Scale className="h-5 w-5" />
            ) : view === 'settlement' ? (
              <ArrowLeftRight className="h-5 w-5" />
            ) : (
              <Receipt className="h-5 w-5" />
            )
          }
          title={
            view === 'balances'
              ? 'No member balances yet'
              : view === 'settlement'
              ? 'No settlements to plan yet'
              : 'No trips to log expenses for'
          }
          description={
            view === 'balances'
              ? 'Create or join a trip first to calculate paid vs consumed totals for each traveler.'
              : view === 'settlement'
              ? 'Create a trip and log shared group expenses to generate simplified peer-to-peer settlements.'
              : 'Create a new trip or join one with an invite code before recording group expenses.'
          }
          actionLabel="Create New Trip"
          onAction={() => setCreateTripModalOpen(true)}
          secondaryActionLabel="Join via Invite Code"
          onSecondaryAction={() => navigate('/join')}
        />
      ) : (
        <>
          {/* Trip Selector Pills */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {trips.map((trip) => {
              const active = trip.id === activeTrip?.id;
              return (
                <button
                  key={trip.id}
                  type="button"
                  onClick={() => setSelectedTripId(trip.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B5BDB] ${
                    active
                      ? 'bg-[#0F172A] text-white'
                      : 'bg-white border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: trip.accentColor }}
                  />
                  {trip.title} ({trip.baseCurrency})
                </button>
              );
            })}
          </div>

          {/* Balances & Settlement Engine for Selected Trip */}
          {activeTrip && (
            <BalancesAndSettlements trip={activeTrip} section={view} />
          )}

          {/* Expense Ledger */}
          {view === 'all' && activeTrip && (
          <div className="space-y-4 pt-2">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <h3 className="text-base font-bold text-[#0F172A]">
                {activeTrip.title} Ledger ({filteredExpenses.length})
              </h3>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <select
                  aria-label="Filter by category"
                  value={categoryFilter}
                  onChange={(e) =>
                    setCategoryFilter(e.target.value as ExpenseCategory | 'all')
                  }
                  className="h-9 px-3 rounded-xl border border-[#E2E8F0] bg-white text-xs font-medium text-[#334155]"
                >
                  <option value="all">All Categories</option>
                  <option value="Accommodation">Accommodation</option>
                  <option value="Food & Dining">Food &amp; Dining</option>
                  <option value="Transport">Transport</option>
                  <option value="Activities">Activities</option>
                  <option value="Groceries">Groceries</option>
                  <option value="Other">Other</option>
                </select>

                <div className="relative w-full sm:w-56">
                  <Search className="h-3.5 w-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter expenses…"
                    aria-label="Search expenses"
                    className="w-full h-9 pl-8 pr-3 rounded-xl border border-[#E2E8F0] bg-white text-xs focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
                  />
                </div>
              </div>
            </div>

            {filteredExpenses.length === 0 ? (
              <EmptyState
                icon={<Receipt className="h-5 w-5" />}
                title={
                  tripExpenses.length === 0
                    ? `No expenses logged for ${activeTrip.title}`
                    : 'No expenses match this filter'
                }
                description={
                  tripExpenses.length === 0
                    ? 'Add your first accommodation, meal, or transit expense to split costs with your group.'
                    : 'Clear the category or search filter to view all recorded expenses for this trip.'
                }
                actionLabel="Log Expense"
                onAction={() => openQuickExpense({ tripId: activeTrip.id })}
                secondaryActionLabel={
                  tripExpenses.length > 0 ? 'Clear Filters' : undefined
                }
                onSecondaryAction={
                  tripExpenses.length > 0
                    ? () => {
                        setCategoryFilter('all');
                        setSearch('');
                      }
                    : undefined
                }
              />
            ) : (
          <>
            {/* Desktop Table */}
            <Card className="hidden md:block overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      <th className="py-3 px-4">Expense</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Paid By</th>
                      <th className="py-3 px-4">Split Method</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9] text-sm">
                    {filteredExpenses.map((exp) => {
                      const payer = getMemberById(members, exp.paidById);
                      const expTrip =
                        trips.find((t) => t.id === exp.tripId) ?? activeTrip;
                      const canEdit = expTrip
                        ? canCurrentUserEditExpense(expTrip, exp)
                        : false;
                      return (
                        <tr
                          key={exp.id}
                          className="hover:bg-[#F8FAFC] transition-colors"
                        >
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-semibold text-[#0F172A]">
                                {exp.title}
                              </p>
                              {exp.isFixedCost && (
                                <Badge variant="indigo">Fixed Cost</Badge>
                              )}
                            </div>
                            <p className="text-xs text-[#64748B]">
                              {exp.date}
                              {exp.notes ? ` · ${exp.notes}` : ''}
                            </p>
                          </td>
                          <td className="py-3.5 px-4">
                            <Badge variant="neutral">{exp.category}</Badge>
                          </td>
                          <td className="py-3.5 px-4">
                            {payer && (
                              <div className="flex items-center gap-2">
                                <Avatar member={payer} size="xs" />
                                <span className="text-xs font-medium text-[#334155]">
                                  {payer.name}
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-[#64748B] capitalize">
                            {exp.splitType} · {exp.splits.length} travelers
                          </td>
                          <td className="py-3.5 px-4 text-right font-bold text-[#0F172A] tabular-nums">
                            <div>{formatCurrency(exp.amount, exp.currency)}</div>
                            {activeTrip && exp.currency !== activeTrip.baseCurrency && (
                              <div className="text-[11px] font-medium text-[#64748B]">
                                ≈{' '}
                                {formatCurrency(
                                  getExpenseAmountInCurrency(
                                    exp,
                                    activeTrip.baseCurrency
                                  ),
                                  activeTrip.baseCurrency
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            {canEdit ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    openQuickExpense({ editingExpense: exp })
                                  }
                                  aria-label={`Edit ${exp.title}`}
                                  className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    showConfirm({
                                      title: 'Delete expense?',
                                      description: `Delete "${exp.title}" (${formatCurrency(
                                        exp.amount,
                                        exp.currency
                                      )})?`,
                                      confirmLabel: 'Delete',
                                      variant: 'danger',
                                      onConfirm: () => deleteExpense(exp.id),
                                    })
                                  }
                                  aria-label={`Delete ${exp.title}`}
                                  className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#FFF1F2] hover:text-[#E11D48] cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-[#64748B]">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>

            {/* Mobile Card List (Zero Horizontal Overflow) */}
            <div className="md:hidden space-y-2.5">
              {filteredExpenses.map((exp) => {
                const payer = getMemberById(members, exp.paidById);
                const expTrip =
                  trips.find((t) => t.id === exp.tripId) ?? activeTrip;
                const canEdit = expTrip
                  ? canCurrentUserEditExpense(expTrip, exp)
                  : false;
                return (
                  <Card key={exp.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-bold text-[#0F172A] truncate">
                            {exp.title}
                          </p>
                          {exp.isFixedCost && (
                            <Badge variant="indigo">Fixed Cost</Badge>
                          )}
                        </div>
                        <p className="text-xs text-[#64748B]">
                          {exp.date} · {exp.category}
                        </p>
                      </div>
                      <div className="text-right tabular-nums shrink-0">
                        <span className="text-sm font-extrabold text-[#0F172A] block">
                          {formatCurrency(exp.amount, exp.currency)}
                        </span>
                        {activeTrip && exp.currency !== activeTrip.baseCurrency && (
                          <span className="text-[11px] font-medium text-[#64748B] block">
                            ≈{' '}
                            {formatCurrency(
                              getExpenseAmountInCurrency(
                                exp,
                                activeTrip.baseCurrency
                              ),
                              activeTrip.baseCurrency
                            )}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F1F5F9]">
                      <div className="flex items-center gap-2 text-xs text-[#475569]">
                        {payer && <Avatar member={payer} size="xs" />}
                        <span>
                          Paid by <strong>{payer?.shortName}</strong> ·{' '}
                          <span className="capitalize">{exp.splitType}</span>
                        </span>
                      </div>
                      {canEdit && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              openQuickExpense({ editingExpense: exp })
                            }
                            aria-label="Edit expense"
                            className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F1F5F9]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              showConfirm({
                                title: 'Delete expense?',
                                description: `Delete "${exp.title}"?`,
                                confirmLabel: 'Delete',
                                variant: 'danger',
                                onConfirm: () => deleteExpense(exp.id),
                              })
                            }
                            aria-label="Delete expense"
                            className="p-1.5 rounded-lg text-[#E11D48] hover:bg-[#FFF1F2]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          </>
        )}
      </div>
      )}
        </>
      )}
    </div>
  );
};
