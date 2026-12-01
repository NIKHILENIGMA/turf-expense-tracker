'use client';

import { Plus, Receipt, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ExpenseCategoryDto } from '@/contracts/sessions';
import { formatInr, rupeesToPaise } from '@/domain/money';

export type DraftExpenseRow = {
  localId: string;
  category: ExpenseCategoryDto;
  label: string;
  unitCostRupees: string;
  quantity: string;
};

const CATEGORY_OPTIONS: readonly {
  value: ExpenseCategoryDto;
  label: string;
  defaultLabel: string;
}[] = [
  { value: 'TURF', label: 'Turf', defaultLabel: 'Turf Slot' },
  { value: 'WATER', label: 'Water', defaultLabel: 'Water Bottles' },
  { value: 'BALL', label: 'Ball', defaultLabel: 'Match Ball' },
  { value: 'OTHER', label: 'Other', defaultLabel: 'Extra Expense' },
];

/** Computes the integer-paise line total for a draft expense row (0 if incomplete/invalid). */
export function computeExpenseRowTotalPaise(row: DraftExpenseRow): number {
  const rupees = Number(row.unitCostRupees);
  const qty = Number(row.quantity);
  if (!Number.isFinite(rupees) || rupees <= 0 || !Number.isInteger(qty) || qty <= 0) {
    return 0;
  }
  return rupeesToPaise(rupees) * qty;
}

/** Sums all valid draft expense rows in integer paise. */
export function computeDraftExpenseTotalPaise(items: readonly DraftExpenseRow[]): number {
  let total = 0;
  for (const item of items) {
    total += computeExpenseRowTotalPaise(item);
  }
  return total;
}

function createExpenseRow(category: ExpenseCategoryDto): DraftExpenseRow {
  const preset = CATEGORY_OPTIONS.find((opt) => opt.value === category);
  return {
    localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    category,
    label: preset?.defaultLabel ?? 'Expense',
    unitCostRupees: '',
    quantity: '1',
  };
}

type ExpenseBuilderProps = {
  items: readonly DraftExpenseRow[];
  disabled?: boolean;
  onChange: (next: DraftExpenseRow[]) => void;
};

/**
 * Dynamic itemized expense builder (`TURF`, `WATER`, `BALL`, `OTHER`) with unit cost
 * in ₹ converted to integer paise, quantity, per-line subtotal, and live total.
 */
export function ExpenseBuilder({ items, disabled = false, onChange }: ExpenseBuilderProps) {
  const totalPaise = computeDraftExpenseTotalPaise(items);

  function addItem(category: ExpenseCategoryDto) {
    onChange([...items, createExpenseRow(category)]);
  }

  function updateItem(localId: string, patch: Partial<Omit<DraftExpenseRow, 'localId'>>) {
    onChange(items.map((item) => (item.localId === localId ? { ...item, ...patch } : item)));
  }

  function removeItem(localId: string) {
    onChange(items.filter((item) => item.localId !== localId));
  }

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-foreground">Itemized Expenses</h2>
          <p className="text-xs text-muted-foreground">
            Log turf booking, water, balls, and any extra costs.
          </p>
        </div>

        <div className="rounded-lg bg-muted px-3 py-1.5 text-right">
          <div className="text-[11px] text-muted-foreground">Total</div>
          <div className="font-mono text-sm font-semibold text-foreground">
            {formatInr(totalPaise)}
          </div>
        </div>
      </div>

      {!disabled ? (
        <div className="flex flex-wrap gap-1.5">
          {CATEGORY_OPTIONS.map((option) => (
            <Button
              key={option.value}
              type="button"
              variant="outline"
              size="xs"
              onClick={() => addItem(option.value)}
            >
              <Plus className="size-3" />
              {option.defaultLabel}
            </Button>
          ))}
        </div>
      ) : null}

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center">
          <Receipt className="mb-2 size-6 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">No expenses added yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Start by adding your turf booking slot or water/ball expenses.
          </p>
          {!disabled ? (
            <Button type="button" size="sm" className="mt-4" onClick={() => addItem('TURF')}>
              <Plus className="size-3.5" />
              Add Turf Slot
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item, index) => {
            const lineTotalPaise = computeExpenseRowTotalPaise(item);
            return (
              <div
                key={item.localId}
                className="space-y-3 rounded-xl border border-border bg-background p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Item #{index + 1}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-foreground">
                      {formatInr(lineTotalPaise)}
                    </span>
                    {!disabled ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Remove item ${index + 1}`}
                        onClick={() => removeItem(item.localId)}
                      >
                        <Trash2 className="size-3.5 text-muted-foreground" />
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <label
                      htmlFor={`expense-cat-${item.localId}`}
                      className="mb-1 block text-[11px] font-medium text-muted-foreground"
                    >
                      Category
                    </label>
                    <select
                      id={`expense-cat-${item.localId}`}
                      value={item.category}
                      disabled={disabled}
                      onChange={(event) =>
                        updateItem(item.localId, {
                          category: event.target.value as ExpenseCategoryDto,
                        })
                      }
                      className="flex h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
                    >
                      {CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-4">
                    <label
                      htmlFor={`expense-label-${item.localId}`}
                      className="mb-1 block text-[11px] font-medium text-muted-foreground"
                    >
                      Description
                    </label>
                    <input
                      id={`expense-label-${item.localId}`}
                      type="text"
                      value={item.label}
                      disabled={disabled}
                      placeholder="e.g. 2hr Turf Slot"
                      onChange={(event) => updateItem(item.localId, { label: event.target.value })}
                      className="flex h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:col-span-5">
                    <div>
                      <label
                        htmlFor={`expense-cost-${item.localId}`}
                        className="mb-1 block text-[11px] font-medium text-muted-foreground"
                      >
                        Unit cost (₹)
                      </label>
                      <input
                        id={`expense-cost-${item.localId}`}
                        type="number"
                        inputMode="decimal"
                        min="1"
                        step="1"
                        placeholder="1500"
                        value={item.unitCostRupees}
                        disabled={disabled}
                        onChange={(event) =>
                          updateItem(item.localId, { unitCostRupees: event.target.value })
                        }
                        className="flex h-9 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-sm text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`expense-qty-${item.localId}`}
                        className="mb-1 block text-[11px] font-medium text-muted-foreground"
                      >
                        Qty
                      </label>
                      <input
                        id={`expense-qty-${item.localId}`}
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max="999"
                        step="1"
                        value={item.quantity}
                        disabled={disabled}
                        onChange={(event) =>
                          updateItem(item.localId, { quantity: event.target.value })
                        }
                        className="flex h-9 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
