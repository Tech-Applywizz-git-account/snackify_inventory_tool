import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';

function todayIST() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function defaultShift() {
  const hour = Number(
    new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false })
  );
  return hour >= 17 ? 'night' : 'morning';
}

function normalizeName(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

export default function MealServedItemsPage() {
  const [date, setDate] = useState(todayIST);
  const [shift, setShift] = useState(defaultShift);
  const [items, setItems] = useState([]);
  const [draft, setDraft] = useState('');
  const [editingIndex, setEditingIndex] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState('');
  const editInputRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    setSaved('');
    setEditingIndex(null);
    setEditDraft('');
    try {
      const data = await api.getServedMealItems(date, shift);
      setItems((data?.items || []).map((item) => item.item_name));
    } catch (e) {
      setErr(e.message || 'Could not load served items');
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [date, shift]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (editingIndex === null) return;
    editInputRef.current?.focus();
    editInputRef.current?.select();
  }, [editingIndex]);

  function addItem() {
    const name = normalizeName(draft);
    if (!name) return;
    if (items.some((item) => item.toLowerCase() === name.toLowerCase())) {
      setErr('That item is already on the list.');
      return;
    }
    if (items.length >= 20) {
      setErr('You can post up to 20 items for one meal.');
      return;
    }
    setItems((prev) => [...prev, name]);
    setDraft('');
    setErr('');
    setSaved('');
  }

  function startEdit(index) {
    setEditingIndex(index);
    setEditDraft(items[index] || '');
    setErr('');
    setSaved('');
  }

  function cancelEdit() {
    setEditingIndex(null);
    setEditDraft('');
  }

  function commitEdit() {
    if (editingIndex === null) return true;
    const name = normalizeName(editDraft);
    if (!name) {
      setErr('Item name cannot be empty.');
      return false;
    }
    const duplicate = items.some(
      (item, index) => index !== editingIndex && item.toLowerCase() === name.toLowerCase()
    );
    if (duplicate) {
      setErr('That item is already on the list.');
      return false;
    }
    setItems((prev) => prev.map((item, index) => (index === editingIndex ? name : item)));
    setEditingIndex(null);
    setEditDraft('');
    setErr('');
    setSaved('');
    return true;
  }

  function removeItem(index) {
    setItems((prev) => prev.filter((_, itemIndex) => itemIndex !== index));
    if (editingIndex === index) {
      cancelEdit();
    } else if (editingIndex !== null && editingIndex > index) {
      setEditingIndex(editingIndex - 1);
    }
    setSaved('');
  }

  async function save() {
    let nextItems = items;
    if (editingIndex !== null) {
      const name = normalizeName(editDraft);
      if (!name) {
        setErr('Item name cannot be empty.');
        return;
      }
      const duplicate = items.some(
        (item, index) => index !== editingIndex && item.toLowerCase() === name.toLowerCase()
      );
      if (duplicate) {
        setErr('That item is already on the list.');
        return;
      }
      nextItems = items.map((item, index) => (index === editingIndex ? name : item));
      setItems(nextItems);
      setEditingIndex(null);
      setEditDraft('');
    }

    setSaving(true);
    setErr('');
    setSaved('');
    try {
      const data = await api.saveServedMealItems({
        meal_date: date,
        shift,
        items: nextItems,
      });
      setItems((data?.items || []).map((item) => item.item_name));
      setSaved(
        nextItems.length
          ? `Saved ${nextItems.length} item${nextItems.length === 1 ? '' : 's'} for ${shift === 'night' ? 'night-shift dinner' : 'day-shift lunch'}. Employees can now rate each item.`
          : 'Cleared the served-item list for this meal.'
      );
    } catch (e) {
      setErr(e.message || 'Could not save served items');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      <div className="text-center">
        <h1 className="text-2xl font-semibold text-slate-900">Today&apos;s served items</h1>
        <p className="mt-1 text-sm text-slate-500">
          Enter every item served for the selected date and shift. Employees will rate each item individually.
        </p>
      </div>

      <div className="card space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-semibold text-slate-700">
            Meal date
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="mt-1 w-full rounded-xl border-2 border-slate-100 px-3 py-2 text-sm focus:border-brand focus:outline-none"
            />
          </label>
          <div>
            <div className="text-sm font-semibold text-slate-700">Shift</div>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {[
                { value: 'morning', label: 'Day shift lunch' },
                { value: 'night', label: 'Night shift dinner' },
              ].map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setShift(option.value)}
                  className={`rounded-xl border-2 px-3 py-2 text-sm font-bold ${
                    shift === option.value
                      ? 'border-brand bg-brand text-white'
                      : 'border-slate-100 bg-white text-slate-600 hover:border-brand/30'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="served-item-name" className="text-sm font-semibold text-slate-700">
            Item name
          </label>
          <div className="mt-1 flex gap-2">
            <input
              id="served-item-name"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addItem();
                }
              }}
              placeholder="e.g. Rice, Dal, Chapati"
              className="flex-1 rounded-xl border-2 border-slate-100 px-3 py-2 text-sm focus:border-brand focus:outline-none"
            />
            <button type="button" className="btn-secondary" onClick={addItem}>
              <Plus size={16} />
              Add
            </button>
          </div>
        </div>

        {loading ? (
          <div className="py-8 text-center text-sm text-slate-400">Loading items…</div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-400">
            No items posted for this meal yet.
          </div>
        ) : (
          <ul className="space-y-2">
            {items.map((name, index) => {
              const editing = editingIndex === index;
              return (
                <li
                  key={`${name}-${index}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2"
                >
                  {editing ? (
                    <input
                      ref={editInputRef}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitEdit();
                        }
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          cancelEdit();
                        }
                      }}
                      aria-label={`Edit ${name}`}
                      className="min-w-0 flex-1 rounded-lg border-2 border-slate-100 bg-white px-2 py-1 text-sm font-semibold text-slate-800 focus:border-brand focus:outline-none"
                    />
                  ) : (
                    <span className="text-sm font-semibold text-slate-800">
                      {index + 1}. {name}
                    </span>
                  )}
                  <div className="flex items-center gap-1">
                    {editing ? (
                      <>
                        <button
                          type="button"
                          onClick={commitEdit}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-emerald-600"
                          aria-label={`Save edited name for ${name}`}
                        >
                          <Check size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700"
                          aria-label={`Cancel editing ${name}`}
                        >
                          <X size={16} />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => startEdit(index)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-brand"
                          aria-label={`Edit ${name}`}
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeItem(index)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-rose-600"
                          aria-label={`Remove ${name}`}
                        >
                          <Trash2 size={16} />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {err && <div className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-600">{err}</div>}
        {saved && <div className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{saved}</div>}

        <button type="button" className="btn-primary w-full" onClick={save} disabled={saving || loading}>
          {saving ? 'Saving…' : 'Save served items'}
        </button>
      </div>
    </div>
  );
}
