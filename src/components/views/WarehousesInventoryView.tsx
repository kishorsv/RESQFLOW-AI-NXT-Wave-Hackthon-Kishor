import React, { useState } from 'react';
import { AlertTriangle, ArrowDownUp, Box, MapPin, Plus, Warehouse as WarehouseIcon, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type {
  DataMode,
  InventoryStock,
  MovementType,
  StockMovement,
  Warehouse,
} from '../../shared/types';

interface WarehousesInventoryViewProps {
  mode: DataMode;
  initialTab?: 'warehouses' | 'inventory';
  warehouses: Warehouse[];
  inventory: InventoryStock[];
  movements: StockMovement[];
  onRefresh: () => void;
}

export const WarehousesInventoryView: React.FC<WarehousesInventoryViewProps> = ({
  mode,
  initialTab = 'inventory',
  warehouses,
  inventory,
  movements,
  onRefresh,
}) => {
  const [tab, setTab] = useState<'warehouses' | 'inventory'>(initialTab);
  const [whFilter, setWhFilter] = useState<string>('all');
  const [moveTarget, setMoveTarget] = useState<InventoryStock | null>(null);
  const [moveType, setMoveType] = useState<MovementType>('inbound');
  const [moveQty, setMoveQty] = useState<number>(100);
  const [moveReason, setMoveReason] = useState('');
  const [showNewWh, setShowNewWh] = useState(false);
  const [whForm, setWhForm] = useState({
    name: '',
    location: '',
    region: 'Tamil Nadu Coastal',
    lat: 13.05,
    lng: 80.22,
    capacityUnits: 20000,
    accessibility: 'high' as 'high' | 'moderate' | 'restricted',
  });
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const filteredInv = inventory.filter((i) => whFilter === 'all' || i.warehouseId === whFilter);
  const whName = (id: string) => warehouses.find((w) => w.id === id)?.name || id;

  const submitMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest('/inventory/movements', {
        method: 'POST',
        body: {
          stockId: moveTarget.id,
          type: moveType,
          quantity: moveQty,
          reason: moveReason,
          expectedVersion: moveTarget.version,
          idempotencyKey: `ui-${moveTarget.id}-${Date.now()}`,
        },
      });
      setMoveTarget(null);
      setMoveReason('');
      setFeedback({ type: 'ok', text: `Atomic ${moveType} movement committed and logged.` });
      onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Stock movement rejected' });
    } finally {
      setBusy(false);
    }
  };

  const createWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest('/warehouses', {
        method: 'POST',
        body: { ...whForm, mode },
      });
      setShowNewWh(false);
      setWhForm({
        name: '',
        location: '',
        region: 'Tamil Nadu Coastal',
        lat: 13.05,
        lng: 80.22,
        capacityUnits: 20000,
        accessibility: 'high',
      });
      setFeedback({ type: 'ok', text: 'Warehouse registered in supply network.' });
      onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to register warehouse' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            Warehouses &amp; Atomic Inventory Ledger
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Concurrency-safe stock control with strict negative-stock prevention, shortage alerts &amp; immutable movement history
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('inventory')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium border ${
              tab === 'inventory'
                ? 'border-cyan-500 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
            }`}
          >
            Inventory Ledger ({inventory.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('warehouses')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium border ${
              tab === 'warehouses'
                ? 'border-cyan-500 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
            }`}
          >
            Warehouses ({warehouses.length})
          </button>
          <button
            type="button"
            onClick={() => setShowNewWh(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Warehouse
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {tab === 'warehouses' ? (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {warehouses.map((wh) => {
            const whItems = inventory.filter((i) => i.warehouseId === wh.id);
            const availSum = whItems.reduce((s, i) => s + i.availableQty, 0);
            return (
              <div
                key={wh.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <WarehouseIcon className="w-4 h-4 text-emerald-500 shrink-0" />
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">{wh.name}</h2>
                  </div>
                  <span
                    className={`text-[11px] font-mono uppercase ${
                      wh.status === 'operational' ? 'text-emerald-500' : 'text-amber-500'
                    }`}
                  >
                    {wh.status}
                  </span>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" />
                    {wh.location} ({wh.lat.toFixed(4)}, {wh.lng.toFixed(4)})
                  </div>
                  <div>
                    Access: <strong className="uppercase">{wh.accessibility}</strong> · {wh.operatingHours}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs tabular-nums pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <div className="text-slate-500">Tracked SKUs</div>
                    <div className="font-semibold text-slate-900 dark:text-white">{whItems.length}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Available Units</div>
                    <div className="font-semibold text-cyan-600 dark:text-cyan-400">
                      {availSum.toLocaleString()}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex items-center gap-3">
            <select
              value={whFilter}
              onChange={(e) => setWhFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="all">All Warehouses</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>

          {/* Inventory Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase font-mono text-[11px]">
                <tr>
                  <th className="py-3 px-4">Item / SKU</th>
                  <th className="py-3 px-4">Warehouse</th>
                  <th className="py-3 px-4 text-right">Available</th>
                  <th className="py-3 px-4 text-right">Reserved</th>
                  <th className="py-3 px-4 text-right">Min Stock</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 tabular-nums">
                {filteredInv.map((item) => {
                  const shortage = item.availableQty < item.minStock;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{item.itemName}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {item.sku} · v{item.version}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{whName(item.warehouseId)}</td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 dark:text-white">
                        {item.availableQty.toLocaleString()} {item.unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-amber-600 dark:text-amber-400">
                        {item.reservedQty.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-500">
                        {item.minStock.toLocaleString()}
                      </td>
                      <td className="py-3 px-4">
                        {shortage ? (
                          <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            SHORTAGE
                          </span>
                        ) : (
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium">NOMINAL</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setMoveTarget(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-cyan-500 text-slate-700 dark:text-slate-200 font-medium"
                        >
                          <ArrowDownUp className="w-3 h-3" />
                          Move Stock
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Immutable Stock Movement Ledger */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Box className="w-4 h-4 text-cyan-500" />
              Immutable Stock Movement History
            </h2>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {movements.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs py-2 border-b border-slate-100 dark:border-slate-800/70 last:border-0"
                >
                  <div>
                    <span className="font-mono uppercase text-cyan-600 dark:text-cyan-400 font-medium">{m.type}</span> ·{' '}
                    <strong className="text-slate-900 dark:text-white">{m.itemName}</strong> ({m.quantity} units: {m.previousAvailable} → {m.newAvailable})
                    <div className="text-[11px] text-slate-500">
                      {m.reason} · by {m.actor} ({m.role})
                    </div>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                    {new Date(m.createdAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Atomic Stock Movement Modal */}
      {moveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <form
            onSubmit={submitMovement}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Record Atomic Stock Movement</h3>
              <button type="button" onClick={() => setMoveTarget(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-white">{moveTarget.itemName}</div>
                <div className="font-mono text-slate-500 mt-0.5">
                  Available: {moveTarget.availableQty} · Reserved: {moveTarget.reservedQty} · v{moveTarget.version}
                </div>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Movement Type</label>
                <select
                  value={moveType}
                  onChange={(e) => setMoveType(e.target.value as MovementType)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  {(['inbound', 'outbound', 'reservation', 'release', 'adjustment', 'damage', 'expiry', 'reconciliation'] as MovementType[]).map(
                    (t) => (
                      <option key={t} value={t}>
                        {t.toUpperCase()}
                      </option>
                    )
                  )}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Quantity ({moveTarget.unit})</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={moveQty}
                  onChange={(e) => setMoveQty(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Audit Reason</label>
                <input
                  required
                  minLength={3}
                  value={moveReason}
                  onChange={(e) => setMoveReason(e.target.value)}
                  placeholder="e.g., Emergency regional restock delivery #RN-102"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setMoveTarget(null)}
                className="px-3.5 py-2 rounded-lg text-xs border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-cyan-600 hover:bg-cyan-500 text-white"
              >
                {busy ? 'Committing...' : 'Commit Movement'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Warehouse Modal */}
      {showNewWh && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <form
            onSubmit={createWarehouse}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Register Relief Warehouse</h3>
              <button type="button" onClick={() => setShowNewWh(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="p-5 grid grid-cols-2 gap-3 text-xs">
              <div className="col-span-2">
                <label className="block text-slate-500 mb-1">Warehouse Name</label>
                <input
                  required
                  value={whForm.name}
                  onChange={(e) => setWhForm({ ...whForm, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-slate-500 mb-1">Location / Address</label>
                <input
                  required
                  value={whForm.location}
                  onChange={(e) => setWhForm({ ...whForm, location: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Latitude</label>
                <input
                  type="number"
                  step="0.0001"
                  required
                  value={whForm.lat}
                  onChange={(e) => setWhForm({ ...whForm, lat: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Longitude</label>
                <input
                  type="number"
                  step="0.0001"
                  required
                  value={whForm.lng}
                  onChange={(e) => setWhForm({ ...whForm, lng: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowNewWh(false)}
                className="px-3.5 py-2 rounded-lg text-xs border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-cyan-600 hover:bg-cyan-500 text-white"
              >
                Register Depot
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
