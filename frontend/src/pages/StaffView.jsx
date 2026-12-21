import { useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth.js';
import { api } from '../lib/api.js';

const CATEGORY_EMOJI = {
  beverage: '☕',
  food: '🥪',
  snack: '🍪',
  meal: '🍱',
  stationery: '📎',
  cleaning: '🧹',
  other: '📦',
  sanitary: '🧼',
  electronic_gadgets: '🔌',
};

function isCafeteriaItemOutOfStock(item) {
  return [item.stock_today, item.stock_servings].some(
    (stock) => stock !== null && stock !== undefined && Number(stock) <= 0
  );
}

// ── OB Leave Form ─────────────────────────────────────────────────────────────
function OBLeaveSection({ userId: _userId }) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const [leaveDate, setLeaveDate] = useState(todayStr);
  const [leaveType, setLeaveType] = useState('full_day');
  const [halfSlot, setHalfSlot] = useState('morning');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState('');
  const [err, setErr] = useState('');
  const [leaves, setLeaves] = useState([]);

  useEffect(() => {
    api
      .listOBLeave()
      .then(setLeaves)
      .catch(() => {});
  }, []);

  async function apply(e) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setSuccess('');
    try {
      await api.applyOBLeave({
        leave_date: leaveDate,
        leave_type: leaveType,
        half_day_slot: leaveType === 'half_day' ? halfSlot : undefined,
        reason: reason || undefined,
      });
      const slotLabel =
        leaveType === 'full_day'
          ? 'Full Day'
          : `Half Day — ${halfSlot === 'morning' ? 'Morning (9am–1pm)' : 'Afternoon (1pm–5pm)'}`;
      setSuccess(
        `✅ Leave applied for ${new Date(leaveDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} (${slotLabel}). Leadership notified.`
      );
      setReason('');
      api
        .listOBLeave()
        .then(setLeaves)
        .catch(() => {});
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function cancelLeave(id) {
    if (!confirm('Cancel this leave?')) return;
    try {
      await api.cancelOBLeave(id);
      setLeaves((l) => l.filter((x) => x.id !== id));
    } catch (e) {
      alert(e.message);
    }
  }

  return (
    <div className="card space-y-4">
      <div>
        <h2 className="font-bold text-slate-900 flex items-center gap-2">🏖 Apply Leave</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Cafeteria switches to self-pickup mode automatically for that slot.
        </p>
      </div>

      <form onSubmit={apply} className="space-y-3">
        {/* Date */}
        <div>
          <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">
            Date
          </label>
          <input
            type="date"
            value={leaveDate}
            min={todayStr}
            onChange={(e) => setLeaveDate(e.target.value)}
            className="w-full border-2 border-slate-100 rounded-xl px-3 py-2 text-sm focus:border-brand focus:outline-none"
          />
        </div>

        {/* Duration */}
        <div>
          <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">
            Duration
          </label>
          <div className="grid grid-cols-2 gap-2">
            {[
              { v: 'full_day', l: '🌞 Full Day' },
              { v: 'half_day', l: '🌤 Half Day' },
            ].map((opt) => (
              <button
                key={opt.v}
                type="button"
                onClick={() => setLeaveType(opt.v)}
                className={`py-2 rounded-xl border-2 font-semibold text-sm transition-all ${
                  leaveType === opt.v
                    ? 'bg-brand text-white border-brand'
                    : 'bg-white text-slate-600 border-slate-100 hover:border-brand/30'
                }`}
              >
                {opt.l}
              </button>
            ))}
          </div>
        </div>

        {/* Half day slot */}
        {leaveType === 'half_day' && (
          <div>
            <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">
              Slot
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { v: 'morning', l: '🌅 Morning (9am–1pm)' },
                { v: 'afternoon', l: '🌇 Afternoon (1pm–5pm)' },
              ].map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  onClick={() => setHalfSlot(opt.v)}
                  className={`py-2 rounded-xl border-2 font-semibold text-xs transition-all ${
                    halfSlot === opt.v
                      ? 'bg-orange-500 text-white border-orange-500'
                      : 'bg-white text-slate-600 border-slate-100 hover:border-orange-200'
                  }`}
                >
                  {opt.l}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Reason */}
        <div>
          <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">
            Reason (optional)
          </label>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Personal work, medical appointment…"
            className="w-full border-2 border-slate-100 rounded-xl px-3 py-2 text-sm focus:border-brand focus:outline-none"
          />
        </div>

        {/* Warning */}
        <div className="p-3 bg-orange-50 border border-orange-100 rounded-xl text-xs text-orange-700">
          ⚠️ This will auto-switch cafeteria to <strong>Self-Pickup mode</strong> for that slot.
          Leadership will be notified on Teams.
        </div>

        {err && <div className="text-xs text-rose-600 font-medium">{err}</div>}
        {success && <div className="text-xs text-emerald-700 font-medium">{success}</div>}

        <button
          type="submit"
          disabled={busy}
          className="w-full h-10 bg-brand text-white rounded-xl font-bold text-sm disabled:opacity-40 flex items-center justify-center gap-2"
        >
          {busy ? (
            <>
              <div className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />{' '}
              Applying…
            </>
          ) : (
            '🏖 Apply Leave & Notify'
          )}
        </button>
      </form>

      {/* Leave history */}
      {leaves.length > 0 && (
        <div>
          <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
            Recent Leaves
          </div>
          <div className="space-y-2">
            {leaves.slice(0, 5).map((l) => (
              <div
                key={l.id}
                className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-100"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-700">
                    {new Date(l.leave_date).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                    })}
                    {' — '}
                    {l.leave_type === 'full_day' ? 'Full Day' : `Half Day (${l.half_day_slot})`}
                  </div>
                  {l.reason && <div className="text-[10px] text-slate-400">{l.reason}</div>}
                </div>
                {l.leave_date >= new Date().toISOString().slice(0, 10) && (
                  <button
                    onClick={() => cancelLeave(l.id)}
                    className="text-[10px] text-rose-500 font-bold hover:underline px-2"
                  >
                    Cancel
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function StaffView() {
  const { profile } = useAuth();
  const isStaff = ['office_boy', 'facility_manager', 'leadership', 'admin'].includes(profile?.role);
  const canAdd = profile?.role === 'leadership';
  const canAddPantryItem = ['leadership', 'admin', 'office_boy'].includes(profile?.role);
  const canManageDiscounts = ['facility_manager', 'leadership', 'admin'].includes(profile?.role);

  const [items, setItems] = useState(null);
  const [officeSupplies, setOfficeSupplies] = useState([]);
  const [cafItems, setCafItems] = useState([]);
  const [discountItems, setDiscountItems] = useState([]);
  const [err, setErr] = useState('');
  const [stockSaving, setStockSaving] = useState({});
  const [discountSaving, setDiscountSaving] = useState({});
  const [activeSection, setActiveSection] = useState('pantry'); // 'pantry' | 'office_supplies'
  const [activeOfficeCat, setActiveOfficeCat] = useState('sanitary');

  // Modal State for adding new entity
  const [showAddModal, setShowAddModal] = useState(false);
  const [modalCategory, setModalCategory] = useState('');
  const [modalSection, setModalSection] = useState(''); // 'pantry' | 'office_supplies'
  const [newItemName, setNewItemName] = useState('');
  const [newItemUnit, setNewItemUnit] = useState('pieces');
  const [newItemCost, setNewItemCost] = useState('');
  const [newItemCount, setNewItemCount] = useState('');
  const [showPantryItemModal, setShowPantryItemModal] = useState(false);
  const [pantryItem, setPantryItem] = useState({
    name: '', category: 'food', emoji: '🍽️', description: '', coinPrice: '',
    stockQuantity: '0', frontName: '', sandwichType: 'regular', customSandwichType: '',
    isSpecialOccasion: false, occasionTag: 'Christmas Special', maxPerUser: '',
    limitWindow: 'campaign', availableFrom: '', availableUntil: '',
  });
  const [uiTheme, setUiTheme] = useState('default');
  const [themeSaving, setThemeSaving] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const sandwichTypeOptions = Array.from(new Set([
    'regular',
    'peanut_butter',
    'mix_fruit_jam',
    'pineapple_jam',
    ...(Array.isArray(cafItems) ? cafItems.map((item) => item.sandwich_type).filter(Boolean) : []),
  ])).filter((value) => value.toLowerCase() !== 'other');

  useEffect(() => {
    api
      .inventoryStatus()
      .then(setItems)
      .catch((e) => setErr(e.message));

    api
      .listOfficeSupplies()
      .then((data) => {
        if (Array.isArray(data)) setOfficeSupplies(data);
      })
      .catch(() => {});

    if (isStaff) {
      // Load ALL cafeteria items including unavailable ones for stock mgmt
      fetch('/api/cafeteria/items', {
        headers: { Authorization: `Bearer ${window.__supabaseSession?.access_token || ''}` },
      })
        .then((r) => r.json())
        .then((data) => { if (Array.isArray(data)) setCafItems(data); })
        .catch(() => {});
      // Use api method (already filters available=true, but that's fine for display)
      api
        .cafeteriaItems()
        .then((data) => { if (Array.isArray(data)) setCafItems(data); })
        .catch(() => {});
      api
        .cafeteriaDiscounts()
        .then((data) => { if (Array.isArray(data)) setDiscountItems(data); })
        .catch(() => {});
    }
    api.getUiTheme().then((d) => setUiTheme(d?.theme === 'christmas' ? 'christmas' : 'default')).catch(() => {});
  }, [isStaff]);

  async function handleToggleTheme(nextTheme) {
    setThemeSaving(true);
    try {
      const res = await api.setUiTheme(nextTheme);
      const active = res?.theme === 'christmas' ? 'christmas' : 'default';
      setUiTheme(active);
      window.dispatchEvent(new CustomEvent('snackify:theme-change', { detail: { theme: active } }));
    } catch (e) {
      alert(`Failed to update theme: ${e.message}`);
    } finally {
      setThemeSaving(false);
    }
  }

  async function saveDiscount(item, changes) {
    setDiscountSaving((state) => ({ ...state, [item.id]: true }));
    try {
      const updated = await api.updateCafeteriaDiscount(item.id, {
        enabled: changes.enabled ?? item.discount_enabled,
        discount_coins: changes.discount_coins ?? item.discount_coins,
      });
      setDiscountItems((current) => current.map((row) => row.id === item.id ? updated : row));
      setCafItems((current) => current.map((row) => row.id === item.id ? updated : row));
    } catch (error) {
      alert(`Failed to save discount: ${error.message}`);
    } finally {
      setDiscountSaving((state) => ({ ...state, [item.id]: false }));
    }
  }

  async function handleDeleteCafeteriaItem(item) {
    if (!window.confirm(`Delete "${item.item_name}" from cafeteria items?`)) return;
    setStockSaving((s) => ({ ...s, [item.id]: true }));
    try {
      await api.deleteCafeteriaItem(item.id);
      setCafItems((prev) => prev.filter((r) => r.id !== item.id));
    } catch (e) {
      alert(`Failed to delete item: ${e.message}`);
    } finally {
      setStockSaving((s) => ({ ...s, [item.id]: false }));
    }
  }

  async function handleResetItemQuotas(item) {
    if (!window.confirm(`Start a fresh booking round for "${item.item_name}"? Previous bookings will stay in history, and all employees can book again.`)) {
      return;
    }
    setStockSaving((s) => ({ ...s, [item.id]: true }));
    try {
      const updated = await api.resetCafeteriaItemQuotas(item.id);
      setCafItems((prev) => prev.map((r) => (r.id === item.id ? { ...r, ...updated } : r)));
    } catch (e) {
      alert(`Failed to reset quotas: ${e.message}`);
    } finally {
      setStockSaving((s) => ({ ...s, [item.id]: false }));
    }
  }

  // Mark an item as out of stock (stock_today = 0) or restore (stock_today = null)
  async function toggleStock(item) {
    const isOut = isCafeteriaItemOutOfStock(item);
    const update = isOut
      ? { stock_today: null, stock_servings: null }
      : { stock_today: 0, stock_servings: 0 };

    setStockSaving((s) => ({ ...s, [item.id]: true }));
    try {
      const updated = await api.updateCafeteriaItem(item.id, update);
      setCafItems((prev) =>
        prev.map((i) =>
          i.id === item.id
            ? {
                ...i,
                stock_today: updated.stock_today,
                stock_servings: updated.stock_servings,
              }
            : i
        )
      );
    } catch (e) {
      alert(`Failed: ${e.message}`);
    } finally {
      setStockSaving((s) => ({ ...s, [item.id]: false }));
    }
  }

  // Reset all items' stock to available
  async function resetAllStock() {
    if (!confirm('Mark all items as available again?')) return;
    const outItems = (Array.isArray(cafItems) ? cafItems : []).filter(isCafeteriaItemOutOfStock);
    for (const item of outItems) {
      await api
        .updateCafeteriaItem(item.id, { stock_today: null, stock_servings: null })
        .catch(() => {});
    }
    setCafItems((prev) =>
      prev.map((i) => ({ ...i, stock_today: null, stock_servings: null }))
    );
  }

  async function handleAddItemSubmit(e) {
    e.preventDefault();
    if (!newItemName.trim()) return;

    setIsSubmitting(true);
    try {
      if (modalSection === 'pantry') {
        const payload = {
          name: newItemName.trim(),
          category: modalCategory,
          unit: newItemUnit,
          cost_per_unit: Number(newItemCost) || 0,
        };
        await api.createProduct(payload);
        const updatedItems = await api.inventoryStatus();
        setItems(updatedItems);
      } else {
        const payload = {
          name: newItemName.trim(),
          category: modalCategory,
          unit: newItemUnit,
          cost_per_unit: Number(newItemCost) || 0,
          current_stock: newItemCount !== '' ? Number(newItemCount) : 0,
        };
        if (editingItem) {
          await api.updateOfficeSupply(editingItem.id, payload);
        } else {
          await api.createOfficeSupply(payload);
        }
        const updatedSupplies = await api.listOfficeSupplies();
        setOfficeSupplies(updatedSupplies);
      }
      setNewItemName('');
      setNewItemUnit('pieces');
      setNewItemCost('');
      setNewItemCount('');
      setEditingItem(null);
      setShowAddModal(false);
    } catch (err) {
      alert(`Failed to add item: ${err.message}`);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleAddPantryItemSubmit(e) {
    e.preventDefault();
    const sandwichType = pantryItem.sandwichType.toLowerCase() === 'other'
      ? pantryItem.customSandwichType.trim()
      : pantryItem.sandwichType.trim();
    if (!sandwichType) return;
    setIsSubmitting(true);
    try {
      await api.addCafeteriaItem({
        item_name: pantryItem.name.trim(),
        category: pantryItem.category,
        emoji: pantryItem.emoji || '🍽️',
        description: pantryItem.description.trim(),
        coin_price: Number(pantryItem.coinPrice),
        stock_quantity: Number(pantryItem.stockQuantity),
        frontend_name: (pantryItem.frontName || pantryItem.name).trim(),
        sandwich_type: sandwichType,
        is_special_occasion: Boolean(pantryItem.isSpecialOccasion),
        occasion_tag: pantryItem.isSpecialOccasion ? (pantryItem.occasionTag.trim() || 'Special') : null,
        max_per_user: pantryItem.maxPerUser !== '' ? Number(pantryItem.maxPerUser) : null,
        limit_window: pantryItem.limitWindow || 'campaign',
        available_from: pantryItem.availableFrom ? new Date(pantryItem.availableFrom).toISOString() : null,
        available_until: pantryItem.availableUntil ? new Date(pantryItem.availableUntil).toISOString() : null,
      });
      const updated = await api.cafeteriaItems(true);
      setCafItems(updated);
      setShowPantryItemModal(false);
      setPantryItem({
        name: '', category: 'food', emoji: '🍽️', description: '', coinPrice: '',
        stockQuantity: '0', frontName: '', sandwichType: 'regular', customSandwichType: '',
        isSpecialOccasion: false, occasionTag: 'Christmas Special', maxPerUser: '',
        limitWindow: 'campaign', availableFrom: '', availableUntil: '',
      });
    } catch (error) {
      alert(`Failed to add pantry item: ${error.message}`);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDeleteOfficeSupply(id) {
    if (!window.confirm('Are you sure you want to delete this item?')) return;
    try {
      await api.deleteOfficeSupply(id);
      setOfficeSupplies((prev) => prev.filter((item) => item.id !== id));
    } catch (e) {
      alert(`Failed to delete item: ${e.message}`);
    }
  }

  async function handleUpdateOfficeSupplyStock(id, newStock) {
    if (newStock < 0) return;
    try {
      const updated = await api.updateOfficeSupply(id, { current_stock: newStock });
      setOfficeSupplies((prev) =>
        prev.map((item) => (item.id === id ? { ...item, current_stock: updated.current_stock } : item))
      );
    } catch (e) {
      alert(`Failed to update stock: ${e.message}`);
    }
  }

  function closeModal() {
    setNewItemName('');
    setNewItemUnit('pieces');
    setNewItemCost('');
    setNewItemCount('');
    setEditingItem(null);
    setShowAddModal(false);
  }

  if (err) return <div className="text-rose-600">{err}</div>;
  if (!items)
    return (
      <div className="flex items-center justify-center py-16 text-slate-400">
        <div className="w-7 h-7 border-2 border-slate-200 border-t-brand rounded-full animate-spin mr-3" />
        Loading…
      </div>
    );

  // Group pantry items
  const grouped = items.reduce((acc, r) => {
    const k = r.category || 'other';
    acc[k] ??= [];
    acc[k].push(r);
    return acc;
  }, {});

  // Group cafeteria items by category
  const safeCafItems = Array.isArray(cafItems) ? cafItems : [];
  const cafGrouped = safeCafItems.reduce((acc, item) => {
    const cat = item.category || 'other';
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(item);
    return acc;
  }, {});
  const cafCats = ['beverage', 'food', 'snack', 'other'].filter((c) => cafGrouped[c]?.length);

  const outOfStockCount = safeCafItems.filter(isCafeteriaItemOutOfStock).length;

  // Categories lists
  const pantryCats = ['consumables', 'coffee_materials', 'beverages', 'washroom', 'other'];
  const officeCats = ['sanitary', 'stationery', 'electronic_gadgets'];

  // Group office supplies
  const officeGrouped = officeSupplies.reduce((acc, r) => {
    const k = r.category || 'stationery';
    acc[k] ??= [];
    acc[k].push(r);
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      {/* ── Tabs for Pantry vs Office Supplies ── */}
      <div className="flex items-center justify-start gap-6 border-b border-slate-200">
        <button
          onClick={() => setActiveSection('pantry')}
          className={`pb-3 font-bold text-sm border-b-2 transition-all ${
            activeSection === 'pantry'
              ? 'border-brand text-brand'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          To Pantry Inventory
        </button>
        <button
          onClick={() => setActiveSection('office_supplies')}
          className={`pb-3 font-bold text-sm border-b-2 transition-all ${
            activeSection === 'office_supplies'
              ? 'border-brand text-brand'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          📎 Office Supplies
        </button>
        {canAddPantryItem && (
          <div className="ml-auto mb-2 flex items-center gap-2">
            {['leadership', 'admin', 'facility_manager'].includes(profile?.role) && (
              <button
                type="button"
                disabled={themeSaving}
                onClick={() => handleToggleTheme(uiTheme === 'christmas' ? 'default' : 'christmas')}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                title="Switch app-wide UI theme"
              >
                {uiTheme === 'christmas' ? '🎄 Theme: Christmas (Switch to Default)' : '🎨 Theme: Default (Switch to Christmas)'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowPantryItemModal(true)}
              className="rounded-xl bg-brand px-4 py-2 text-xs font-bold text-white hover:opacity-90"
            >
              + Add Pantry Item
            </button>
          </div>
        )}
      </div>

      {activeSection === 'pantry' ? (
        <>
          {/* ── OB Leave Section ── */}
          {profile?.role === 'office_boy' && <OBLeaveSection userId={profile.id} />}

          {discountItems.length > 0 && (
            <div className="card overflow-hidden">
              <div className="mb-4">
                <h2 className="font-bold text-slate-900">Cafeteria coin discounts</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Enabled discounts are subtracted for each unit when the customer has the required coin balance.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs font-bold text-slate-500">
                      <th className="px-2 py-2">Product</th>
                      <th className="px-2 py-2 text-center">Enabled</th>
                      <th className="px-2 py-2">Discount %</th>
                      <th className="px-2 py-2">Discount coins</th>
                    </tr>
                  </thead>
                  <tbody>
                    {discountItems.map((item) => {
                      const saving = discountSaving[item.id];
                      return (
                        <tr key={item.id} className="border-b border-slate-100 last:border-0">
                          <td className="px-2 py-3 font-medium text-slate-800">
                            {item.frontend_name || item.display_name || item.item_name}
                            <span className="text-xs text-slate-400 ml-1">({item.original_token_price})</span>
                          </td>
                          <td className="px-2 py-3 text-center">
                            <input
                              type="checkbox"
                              checked={Boolean(item.discount_enabled)}
                              disabled={!canManageDiscounts || saving}
                              onChange={(event) => saveDiscount(item, { enabled: event.target.checked })}
                              className="h-4 w-4 accent-emerald-600"
                            />
                          </td>
                          <td className="px-2 py-3 font-bold text-emerald-700">{item.discount_percent || 0}%</td>
                          <td className="px-2 py-3">
                            <input
                              type="number"
                              min="0"
                              max={item.original_token_price || 0}
                              defaultValue={item.discount_coins || 0}
                              disabled={!canManageDiscounts || saving}
                              onBlur={(event) => {
                                const value = Math.max(0, parseInt(event.target.value, 10) || 0);
                                if (value !== Number(item.discount_coins || 0)) saveDiscount(item, { discount_coins: value });
                              }}
                              className="w-24 rounded-lg border border-slate-200 px-2 py-1.5 text-sm focus:border-brand focus:outline-none disabled:bg-slate-50"
                            />
                            {saving && <span className="ml-2 text-xs text-slate-400">Saving...</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── Today's Cafeteria Stock (office boy controls) ── */}
          {isStaff && safeCafItems.length > 0 && (
            <div className="card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-bold text-slate-900">Today's Cafeteria Stock</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Toggle to mark items as out of stock — employees will see "😔 Out today" and can't
                    order.
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {outOfStockCount > 0 && (
                    <span className="text-xs bg-rose-100 text-rose-600 font-bold px-2.5 py-1 rounded-full">
                      {outOfStockCount} out of stock
                    </span>
                  )}
                  {outOfStockCount > 0 && (
                    <button
                      onClick={resetAllStock}
                      className="text-xs text-brand font-bold hover:underline"
                    >
                      Reset all →
                    </button>
                  )}
                </div>
              </div>

              {cafCats.map((cat) => (
                <div key={cat}>
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-sm">{CATEGORY_EMOJI[cat]}</span>
                    <div className="text-xs font-bold text-slate-400 uppercase tracking-wider capitalize">
                      {cat === 'beverage'
                        ? 'Drinks'
                        : cat === 'food'
                          ? 'Food'
                          : cat === 'snack'
                            ? 'Snacks'
                            : cat}
                    </div>
                    <div className="h-px flex-1 bg-slate-100" />
                  </div>
                  <div className="space-y-2">
                    {cafGrouped[cat].map((item) => {
                      const isOut = isCafeteriaItemOutOfStock(item);
                      const saving = stockSaving[item.id];
                      return (
                        <div
                          key={item.id}
                          className={`flex items-center justify-between p-3 rounded-xl border transition-all ${
                            isOut ? 'bg-rose-50 border-rose-100' : 'bg-slate-50 border-slate-100'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className={isOut ? 'grayscale' : ''}>{item.emoji || '☕'}</span>
                            <div>
                              <div
                                className={`text-sm font-semibold ${isOut ? 'text-slate-400 line-through' : 'text-slate-800'}`}
                              >
                                {item.item_name}
                                {item.is_special_occasion && (
                                  <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                    🎄 {item.occasion_tag || 'Special'}
                                  </span>
                                )}
                                {item.max_per_user != null && (
                                  <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                    Max {item.max_per_user}/{item.limit_window === 'daily' ? 'day' : item.limit_window === 'weekly' ? 'wk' : 'event'}
                                  </span>
                                )}
                              </div>
                              {isOut && (
                                <div className="text-xs text-rose-500 font-medium">
                                  Out of stock today
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {(item.max_per_user != null || item.is_special_occasion) &&
                              ['leadership', 'admin', 'facility_manager'].includes(profile?.role) && (
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => handleResetItemQuotas(item)}
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                  title="Start a fresh booking round without deleting past history"
                                >
                                  🔄 Reset Quotas
                                </button>
                              )}
                            {['leadership', 'admin', 'facility_manager'].includes(profile?.role) && (
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => handleDeleteCafeteriaItem(item)}
                                className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                                title="Delete this cafeteria item"
                              >
                                🗑️
                              </button>
                            )}
                            <button
                              onClick={() => toggleStock(item)}
                            disabled={saving}
                            className={`relative w-11 rounded-full transition-colors shrink-0 ${
                              isOut ? 'bg-rose-400' : 'bg-emerald-400'
                            }`}
                            style={{ height: 24 }}
                            title={
                              isOut ? 'Click to mark as available' : 'Click to mark as out of stock'
                            }
                          >
                            {saving ? (
                              <div className="absolute inset-0 flex items-center justify-center">
                                <div className="w-3 h-3 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                              </div>
                            ) : (
                              <div
                                className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-all ${isOut ? 'left-1' : 'left-6'}`}
                              />
                            )}
                          </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div>
            <h1 className="text-2xl font-semibold">What's in the pantry</h1>
            <p className="text-sm text-slate-500">Updated daily by the facility manager.</p>
          </div>
          {pantryCats.map((cat) => {
            const rows = grouped[cat] || [];
            return (
              <div key={cat} className="card">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-semibold capitalize flex items-center gap-2">
                    <span>{CATEGORY_EMOJI[cat] || '📦'}</span>
                    <span>{cat.replace('_', ' ')}</span>
                  </h2>
                  {canAdd && (
                    <button
                      onClick={() => {
                        setModalSection('pantry');
                        setModalCategory(cat);
                        setShowAddModal(true);
                      }}
                      className="text-xs font-bold text-brand hover:underline flex items-center gap-1"
                    >
                      ➕ Add Item
                    </button>
                  )}
                </div>
                {rows.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">No items in this category yet.</p>
                ) : (
                  <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {rows.map((r) => {
                      const isOut = r.stock_status === 'out_of_stock';
                      const isLow = r.stock_status === 'low';
                      return (
                        <li
                          key={r.product_id}
                          className={`p-3 rounded-lg border flex items-center justify-between ${
                            isOut
                              ? 'border-rose-200 bg-rose-50 text-rose-900'
                              : isLow
                                ? 'border-amber-200 bg-amber-50 text-amber-900'
                                : 'border-slate-200 bg-white'
                          }`}
                        >
                          <span className="font-medium text-sm">{r.product_name}</span>
                          <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                            {isOut ? 'out' : `${r.current_stock} ${r.unit}`}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </>
      ) : (
        <>
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold">Office Supplies</h1>
              <p className="text-sm text-slate-500">Tracked office supplies and essentials.</p>
            </div>
            {canAdd && (
              <button
                type="button"
                onClick={() => {
                  setModalSection('office_supplies');
                  setModalCategory(activeOfficeCat);
                  setShowAddModal(true);
                }}
                className="shrink-0 text-xs font-bold text-brand hover:underline flex items-center gap-1"
              >
                ➕ Add Item
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
            {/* Sidebar Column */}
            <div className="md:col-span-1 space-y-1">
              {officeCats.map((cat) => {
                const isActive = activeOfficeCat === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveOfficeCat(cat)}
                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold text-sm text-left transition-all ${
                      isActive
                        ? 'bg-brand/10 text-brand border-l-4 border-brand shadow-sm'
                        : 'bg-white text-slate-600 border border-slate-100 hover:bg-slate-50'
                    }`}
                  >
                    <span>{CATEGORY_EMOJI[cat] || '📎'}</span>
                    <span className="capitalize">{cat.replace('_', ' ')}</span>
                  </button>
                );
              })}
            </div>

            {/* Selected Category Content Column */}
            <div className="md:col-span-3">
              {(() => {
                const cat = activeOfficeCat;
                const rows = officeGrouped[cat] || [];
                return (
                  <div className="card space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <h2 className="font-bold text-lg text-slate-800 capitalize flex items-center gap-2">
                        <span>{CATEGORY_EMOJI[cat] || '📎'}</span>
                        <span>{cat.replace('_', ' ')}</span>
                      </h2>
                    </div>
                    {rows.length === 0 ? (
                      <p className="text-sm text-slate-400 italic py-4">No items in this category yet.</p>
                    ) : (
                      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {rows.map((r) => {
                          const isOut = Number(r.current_stock) <= 0;
                          const isLow = Number(r.current_stock) <= Number(r.min_threshold);
                          return (
                            <li
                              key={r.id}
                              onClick={() => {
                                if (!canAdd) return;
                                setEditingItem(r);
                                setNewItemName(r.name);
                                setNewItemUnit(r.unit);
                                setNewItemCost(r.cost_per_unit || '');
                                setNewItemCount(r.current_stock || '0');
                                setModalCategory(r.category);
                                setModalSection('office_supplies');
                                setShowAddModal(true);
                              }}
                              className={`p-3 rounded-lg border flex items-center justify-between transition-all ${
                                canAdd ? 'cursor-pointer hover:shadow-sm hover:border-slate-300' : ''
                              } ${
                                isOut
                                  ? 'border-rose-200 bg-rose-50 text-rose-900'
                                  : isLow
                                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                                    : 'border-slate-200 bg-white'
                              }`}
                            >
                              <span className="font-medium text-sm">{r.name}</span>
                              <div className="flex items-center gap-2">
                                {canAdd && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleUpdateOfficeSupplyStock(r.id, Math.max(0, Number(r.current_stock) - 1));
                                    }}
                                    className="w-6 h-6 flex items-center justify-center rounded bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-sm transition-all"
                                    title="Decrease Stock"
                                  >
                                    -
                                  </button>
                                )}
                                <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600 min-w-[65px] text-center">
                                  {isOut ? 'out' : `${Math.round(r.current_stock)} ${r.unit}`}
                                </span>
                                {canAdd && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleUpdateOfficeSupplyStock(r.id, Number(r.current_stock) + 1);
                                    }}
                                    className="w-6 h-6 flex items-center justify-center rounded bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-sm transition-all"
                                    title="Increase Stock"
                                  >
                                    +
                                  </button>
                                )}
                                {canAdd && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeleteOfficeSupply(r.id);
                                    }}
                                    className="text-slate-400 hover:text-rose-600 hover:bg-rose-50 p-1.5 rounded transition-all flex items-center justify-center ml-1"
                                    title="Delete Item"
                                  >
                                    <svg
                                      xmlns="http://www.w3.org/2000/svg"
                                      width="14"
                                      height="14"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="2.5"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    >
                                      <path d="M3 6h18" />
                                      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                                      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                                      <line x1="10" x2="10" y1="11" y2="17" />
                                      <line x1="14" x2="14" y1="11" y2="17" />
                                    </svg>
                                  </button>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </>
      )}

      {/* ── Add Entity Modal ── */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl border border-slate-100">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-lg text-slate-800">
                {editingItem ? '✏️ Edit Office Item' : `➕ Add ${modalSection === 'pantry' ? 'Pantry' : 'Office'} Item`}
              </h3>
              <button
                onClick={closeModal}
                className="text-slate-400 hover:text-slate-600 font-bold"
              >
                ✕
              </button>
            </div>
            
            <form onSubmit={handleAddItemSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                  Item Name
                </label>
                <input
                  type="text"
                  required
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  placeholder="e.g. A4 Paper, Hand Sanitizer..."
                  className="w-full border-2 border-slate-100 rounded-xl px-3 py-2 text-sm focus:border-brand focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                  Category
                </label>
                <input
                  type="text"
                  disabled
                  value={modalCategory.replace('_', ' ')}
                  className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl px-3 py-2 text-sm text-slate-500 capitalize"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                    Unit
                  </label>
                  <select
                    value={newItemUnit}
                    onChange={(e) => setNewItemUnit(e.target.value)}
                    className="w-full border-2 border-slate-100 rounded-xl px-3 py-2 text-sm focus:border-brand focus:outline-none bg-white"
                  >
                    <option value="pieces">Pieces</option>
                    <option value="packs">Packs</option>
                    <option value="kg">kg</option>
                    <option value="liters">Liters</option>
                    <option value="boxes">Boxes</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                    Cost per Unit (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={newItemCost}
                    onChange={(e) => setNewItemCost(e.target.value)}
                    placeholder="0.00"
                    className="w-full border-2 border-slate-100 rounded-xl px-3 py-2 text-sm focus:border-brand focus:outline-none"
                  />
                </div>
              </div>

              {modalSection === 'office_supplies' && (
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                    Current Count
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={newItemCount}
                    onChange={(e) => setNewItemCount(e.target.value)}
                    placeholder="0"
                    className="w-full border-2 border-slate-100 rounded-xl px-3 py-2 text-sm focus:border-brand focus:outline-none"
                  />
                </div>
              )}

              <div className="flex gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeModal}
                  className="flex-1 h-10 border border-slate-200 text-slate-600 rounded-xl font-bold text-sm hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 h-10 bg-brand text-white rounded-xl font-bold text-sm disabled:opacity-50"
                >
                  {isSubmitting ? (editingItem ? 'Saving...' : 'Adding...') : (editingItem ? 'Save Changes' : 'Add Item')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showPantryItemModal && canAddPantryItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-bold text-slate-800">Add Pantry Item</h3>
                <p className="text-xs text-slate-500">Add a regular or special-occasion item to the employee cafeteria.</p>
              </div>
              <button type="button" onClick={() => setShowPantryItemModal(false)} className="text-xl text-slate-400 hover:text-slate-600">✕</button>
            </div>
            <form onSubmit={handleAddPantryItemSubmit} className="grid grid-cols-2 gap-3.5">
              <div className="col-span-2">
                <label htmlFor="pantry-product-name" className="block text-xs font-bold text-slate-600 mb-1">
                  Product Name <span className="text-rose-500">*</span>
                </label>
                <input
                  id="pantry-product-name"
                  required
                  placeholder="e.g. Christmas Plum Cake"
                  value={pantryItem.name}
                  onChange={(e) => setPantryItem({ ...pantryItem, name: e.target.value })}
                  className="w-full rounded-xl border-2 border-slate-100 px-3 py-2 text-sm focus:border-brand focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="pantry-category" className="block text-xs font-bold text-slate-600 mb-1">
                  Category
                </label>
                <select
                  id="pantry-category"
                  value={pantryItem.category}
                  onChange={(e) => {
                    const nextCat = e.target.value;
                    const catEmojis = { food: '🍽️', snack: '🍿', beverage: '☕', meal: '🍱' };
                    const isDefaultEmoji = !pantryItem.emoji || Object.values(catEmojis).includes(pantryItem.emoji);
                    setPantryItem({
                      ...pantryItem,
                      category: nextCat,
                      emoji: isDefaultEmoji ? (catEmojis[nextCat] || '🍽️') : pantryItem.emoji,
                    });
                  }}
                  className="w-full rounded-xl border-2 border-slate-100 px-3 py-2 text-sm bg-white focus:border-brand focus:outline-none"
                >
                  <option value="food">Food</option>
                  <option value="snack">Snack</option>
                  <option value="beverage">Beverage</option>
                  <option value="meal">Meal</option>
                </select>
              </div>

              <div>
                <label htmlFor="pantry-emoji" className="block text-xs font-bold text-slate-600 mb-1">
                  Icon / Emoji <span className="text-rose-500">*</span>
                </label>
                <input
                  id="pantry-emoji"
                  required
                  placeholder="e.g. 🍰 or 🎄"
                  value={pantryItem.emoji}
                  onChange={(e) => setPantryItem({ ...pantryItem, emoji: e.target.value })}
                  className="w-full rounded-xl border-2 border-slate-100 px-3 py-2 text-sm focus:border-brand focus:outline-none"
                />
              </div>

              <div className="col-span-2">
                <label htmlFor="pantry-description" className="block text-xs font-bold text-slate-600 mb-1">
                  Description <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <textarea
                  id="pantry-description"
                  rows={2}
                  placeholder="Short note shown to employees under the item name"
                  value={pantryItem.description}
                  onChange={(e) => setPantryItem({ ...pantryItem, description: e.target.value })}
                  className="w-full rounded-xl border-2 border-slate-100 px-3 py-2 text-sm focus:border-brand focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="pantry-coin-price" className="block text-xs font-bold text-slate-600 mb-1">
                  Coin Price <span className="font-normal text-slate-400">(0 = Free)</span>
                </label>
                <input
                  id="pantry-coin-price"
                  required
                  min="0"
                  type="number"
                  placeholder="e.g. 0 or 15"
                  value={pantryItem.coinPrice}
                  onChange={(e) => setPantryItem({ ...pantryItem, coinPrice: e.target.value })}
                  className="w-full rounded-xl border-2 border-slate-100 px-3 py-2 text-sm focus:border-brand focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="pantry-stock-qty" className="block text-xs font-bold text-slate-600 mb-1">
                  Initial Stock Quantity <span className="text-rose-500">*</span>
                </label>
                <input
                  id="pantry-stock-qty"
                  required
                  min="0"
                  type="number"
                  placeholder="e.g. 50"
                  value={pantryItem.stockQuantity}
                  onChange={(e) => setPantryItem({ ...pantryItem, stockQuantity: e.target.value })}
                  className="w-full rounded-xl border-2 border-slate-100 px-3 py-2 text-sm focus:border-brand focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="pantry-frontend-name" className="block text-xs font-bold text-slate-600 mb-1">
                  Display Name <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  id="pantry-frontend-name"
                  placeholder="Defaults to Product Name"
                  value={pantryItem.frontName}
                  onChange={(e) => setPantryItem({ ...pantryItem, frontName: e.target.value })}
                  className="w-full rounded-xl border-2 border-slate-100 px-3 py-2 text-sm focus:border-brand focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="pantry-sandwich-type" className="block text-xs font-bold text-slate-600 mb-1">
                  Prep / Spread Type
                </label>
                <input
                  id="pantry-sandwich-type"
                  list="pantry-sandwich-types"
                  value={pantryItem.sandwichType}
                  onChange={(e) => setPantryItem({ ...pantryItem, sandwichType: e.target.value })}
                  placeholder="Default: regular"
                  className="w-full rounded-xl border-2 border-slate-100 px-3 py-2 text-sm focus:border-brand focus:outline-none"
                />
                <datalist id="pantry-sandwich-types">
                  {sandwichTypeOptions.map((sandwichType) => <option key={sandwichType} value={sandwichType} />)}
                  <option value="Other" />
                </datalist>
                {pantryItem.sandwichType.toLowerCase() === 'other' && (
                  <input
                    required
                    value={pantryItem.customSandwichType}
                    onChange={(e) => setPantryItem({ ...pantryItem, customSandwichType: e.target.value })}
                    placeholder="Enter custom prep type"
                    className="mt-2 w-full rounded-xl border-2 border-slate-100 px-3 py-2 text-sm focus:border-brand focus:outline-none"
                  />
                )}
              </div>

              <div className="col-span-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                <label className="flex items-center justify-between text-xs font-bold text-slate-700 cursor-pointer">
                  <span>🎄 Special Occasion &amp; Booking Limit</span>
                  <input
                    type="checkbox"
                    checked={pantryItem.isSpecialOccasion}
                    onChange={(e) => setPantryItem({ ...pantryItem, isSpecialOccasion: e.target.checked })}
                    className="h-4 w-4 accent-brand"
                  />
                </label>
                <p className="text-[11px] text-slate-500">
                  Highlight this item for an event (e.g. Christmas) and restrict how many units each employee can book.
                </p>

                {pantryItem.isSpecialOccasion && (
                  <div>
                    <label htmlFor="pantry-occasion-tag" className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Occasion Badge Label
                    </label>
                    <input
                      id="pantry-occasion-tag"
                      placeholder="e.g. Christmas Special"
                      value={pantryItem.occasionTag}
                      onChange={(e) => setPantryItem({ ...pantryItem, occasionTag: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Max Qty Per User (blank = unlimited)
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      placeholder="e.g. 1 or 2"
                      value={pantryItem.maxPerUser}
                      onChange={(e) => setPantryItem({ ...pantryItem, maxPerUser: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Limit Period
                    </label>
                    <select
                      value={pantryItem.limitWindow}
                      onChange={(e) => setPantryItem({ ...pantryItem, limitWindow: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm"
                    >
                      <option value="campaign">Per Event (Total)</option>
                      <option value="daily">Per Day</option>
                      <option value="weekly">Per Week</option>
                    </select>
                  </div>
                </div>

                {pantryItem.isSpecialOccasion && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">Available From</label>
                      <input
                        type="datetime-local"
                        value={pantryItem.availableFrom}
                        onChange={(e) => setPantryItem({ ...pantryItem, availableFrom: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">Available Until</label>
                      <input
                        type="datetime-local"
                        value={pantryItem.availableUntil}
                        onChange={(e) => setPantryItem({ ...pantryItem, availableUntil: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="col-span-2 flex gap-3 border-t border-slate-100 pt-3">
                <button type="button" onClick={() => setShowPantryItemModal(false)} className="flex-1 rounded-xl border border-slate-200 py-2 text-sm font-bold text-slate-600">Cancel</button>
                <button type="submit" disabled={isSubmitting} className="flex-1 rounded-xl bg-brand py-2 text-sm font-bold text-white disabled:opacity-50">{isSubmitting ? 'Adding...' : 'Add Item'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
