'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  Edit3,
  History,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { MenuItemImage } from '@/components/menu/MenuItemImage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  filterMenuItems,
  formatCapacityDisplay,
  formatCutoffDisplay,
  getPreBookingLabel,
  getPrepTypeBadgeLabel,
  validateMenuItemInput,
  type MenuItemFormInput,
} from '@/lib/domain/menu';
import {
  adminDeleteMenuItem,
  adminSaveMenuItem,
  adminToggleMenuFeatured,
  seedMenuItems,
  subscribeMenuAuditLogs,
  subscribeMenuItems,
  type MenuActor,
} from '@/lib/firebase/menuService';
import {
  MENU_CATEGORIES,
  type AuditLogDoc,
  type AvailabilityStatus,
  type CancelCutoffMode,
  type CapacityMode,
  type MenuCategory,
  type MenuItemDoc,
  type PreBookingType,
  type PrepType,
} from '@/types/firestore';

function createEmptyForm(): MenuItemFormInput {
  return {
    name: '',
    nameHi: '',
    description: '',
    descriptionHi: '',
    category: 'Snacks',
    price: 40,
    prepType: 'B',
    preBookingType: 'optional',
    batchSize: 4,
    batchTimeMinutes: 5,
    bufferMinutes: 5,
    slotCapacity: 8,
    capacityMode: 'slot',
    dailyLimit: undefined,
    cancelCutoffMinutes: 20,
    cancelCutoffMode: 'minutes',
    availabilityStatus: 'AVAILABLE',
    limitedQtyRemaining: undefined,
    isVeg: true,
    featured: false,
    imageKeyword: '',
    imageUrl:
      'https://images.pexels.com/photos/5560763/pexels-photo-5560763.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    calories: 250,
  };
}

function toFormInput(item: MenuItemDoc): MenuItemFormInput {
  return {
    id: item.id,
    name: item.name,
    nameHi: item.nameHi,
    description: item.description ?? '',
    descriptionHi: item.descriptionHi ?? '',
    category: item.category,
    price: item.price,
    prepType: item.prepType,
    preBookingType: item.preBookingType,
    batchSize: item.batchSize,
    batchTimeMinutes: item.batchTimeMinutes,
    bufferMinutes: item.bufferMinutes,
    slotCapacity: item.slotCapacity,
    capacityMode: item.capacityMode,
    dailyLimit: item.dailyLimit,
    cancelCutoffMinutes: item.cancelCutoffMinutes,
    cancelCutoffMode: item.cancelCutoffMode,
    availabilityStatus: item.availabilityStatus,
    limitedQtyRemaining: item.limitedQtyRemaining,
    isVeg: item.isVeg,
    featured: Boolean(item.featured),
    imageKeyword: item.imageKeyword,
    imageUrl: item.imageUrl,
    calories: item.calories,
  };
}

export function AdminMenuManager({ actor }: { actor: MenuActor }) {
  const [items, setItems] = useState<MenuItemDoc[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const [selectedCategory, setSelectedCategory] = useState<'All' | MenuCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeView, setActiveView] = useState<'catalog' | 'audit'>('catalog');

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItemDoc | null>(null);
  const [form, setForm] = useState<MenuItemFormInput>(createEmptyForm);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [featuringId, setFeaturingId] = useState<string | null>(null);

  const autoSeededRef = useRef(false);
  const actorRef = useRef(actor);
  actorRef.current = actor;

  useEffect(() => {
    const unsubMenu = subscribeMenuItems(
      (docs) => {
        setItems(docs);
        setLoading(false);
        if (docs.length === 0 && !autoSeededRef.current) {
          autoSeededRef.current = true;
          void seedMenuItems(actorRef.current, { overwriteExisting: false })
            .then((res) => {
              if (res.seededCount > 0) {
                toast.success(
                  `Seeded ${res.seededCount} menu items to Firestore.`
                );
              }
            })
            .catch(() => {
              // Admin can retry manually with the Seed Missing Items button
            });
        }
      },
      (err) => {
        toast.error('Failed to load menu items', { description: err.message });
        setLoading(false);
      }
    );

    const unsubLogs = subscribeMenuAuditLogs(
      (logs) => setAuditLogs(logs),
      () => undefined
    );

    return () => {
      unsubMenu();
      unsubLogs();
    };
  }, []);

  const filteredItems = useMemo(
    () =>
      filterMenuItems(items, {
        category: selectedCategory,
        searchQuery,
        vegOnly: false,
        availableNowOnly: false,
        preBookRecommendedOnly: false,
      }),
    [items, selectedCategory, searchQuery]
  );

  const handleSeed = async (overwriteExisting: boolean) => {
    setSeeding(true);
    try {
      const res = await seedMenuItems(actor, { overwriteExisting });
      if (res.seededCount === 0) {
        toast.info('All 28 default canteen items are already present.');
      } else {
        toast.success(`Synced ${res.seededCount} menu items to Firestore.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to seed items.';
      toast.error('Seed failed', { description: msg });
    } finally {
      setSeeding(false);
    }
  };

  const openCreateModal = () => {
    setEditingItem(null);
    setForm(createEmptyForm());
    setFormErrors({});
    setDialogOpen(true);
  };

  const openEditModal = (item: MenuItemDoc) => {
    setEditingItem(item);
    setForm(toFormInput(item));
    setFormErrors({});
    setDialogOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateMenuItemInput(form);
    if (!check.valid) {
      setFormErrors(check.errors);
      return;
    }
    setFormErrors({});
    setSaving(true);
    try {
      await adminSaveMenuItem({
        input: form,
        existingItem: editingItem,
        actor,
      });
      toast.success(
        editingItem ? `Updated ${form.name}` : `Added ${form.name} to menu`
      );
      setDialogOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save menu item.';
      toast.error('Save failed', { description: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: MenuItemDoc) => {
    setDeletingId(item.id);
    try {
      await adminDeleteMenuItem({ item, actor });
      toast.success(`Removed ${item.name} from menu catalog`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete item.';
      toast.error('Delete failed', { description: msg });
    } finally {
      setDeletingId(null);
    }
  };

  const handleToggleFeatured = async (item: MenuItemDoc) => {
    setFeaturingId(item.id);
    try {
      const nextFeatured = !item.featured;
      await adminToggleMenuFeatured({
        item,
        allItems: items,
        featured: nextFeatured,
        actor,
      });
      toast.success(
        nextFeatured
          ? `${item.name} is now featured on the landing hero`
          : `Removed ${item.name} from hero highlight`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to update hero highlight.';
      toast.error('Feature update failed', { description: msg });
    } finally {
      setFeaturingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Primary Controls */}
      <div className="flex flex-col gap-4 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-5 mealo-card-shadow lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold sm:text-3xl">
            Admin Menu Management
          </h1>
          <p className="mt-1 text-sm text-[var(--mealo-muted)]">
            Full control over INR pricing, prep type (A/B/C/D), batch timing, cutoff rules, and seed catalog ({items.length} items live).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={seeding}
            onClick={() => handleSeed(false)}
          >
            {seeding ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Database className="h-4 w-4" />
            )}
            <span>Seed Missing Items</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={seeding}
            onClick={() => handleSeed(true)}
          >
            <Sparkles className="h-4 w-4" />
            <span>Restore 28 Defaults</span>
          </Button>
          <Button type="button" onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            <span>Add Menu Item</span>
          </Button>
        </div>
      </div>

      {/* View Switcher + Filter Bar */}
      <div className="space-y-4 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-4 mealo-card-shadow">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveView('catalog')}
              className={`min-h-[40px] rounded-xl border px-4 py-1.5 text-xs font-semibold ${
                activeView === 'catalog'
                  ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                  : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]'
              }`}
            >
              Menu Catalog ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveView('audit')}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-4 py-1.5 text-xs font-semibold ${
                activeView === 'audit'
                  ? 'border-[#FF8A3D] bg-[#FF8A3D] text-[#1F2937]'
                  : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>Menu Audit Trail ({auditLogs.length})</span>
            </button>
          </div>

          {activeView === 'catalog' && (
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mealo-muted)]" />
              <Input
                placeholder="Search items..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>
          )}
        </div>

        {activeView === 'catalog' && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {(['All', ...MENU_CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[40px] whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-semibold shrink-0 ${
                  selectedCategory === cat
                    ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                    : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      ) : activeView === 'audit' ? (
        <Card className="p-5 space-y-3">
          <h2 className="font-heading text-lg font-bold">
            Menu Change Audit Log
          </h2>
          {auditLogs.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--mealo-muted)]">
              No menu audit entries recorded yet.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 text-xs space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[#2F9E44]">
                      {log.action}
                    </span>
                    <span className="text-[var(--mealo-muted)]">
                      {log.actorName || log.actorId} ({log.actorRole})
                      {log.createdAt?.toDate
                        ? ` · ${log.createdAt.toDate().toLocaleString()}`
                        : ''}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[var(--mealo-charcoal)]">
                    {log.summary}
                  </p>
                  {(log.oldValue || log.newValue) && (
                    <p className="font-mono text-[11px] text-[var(--mealo-muted)] break-all">
                      {log.oldValue ?? '—'} → {log.newValue ?? '—'}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : filteredItems.length === 0 ? (
        <Card className="p-10 text-center space-y-3">
          <p className="font-heading text-lg font-bold">
            {items.length === 0 ? 'No menu items yet' : 'No matching items'}
          </p>
          <p className="mx-auto max-w-md text-sm text-[var(--mealo-muted)]">
            {items.length === 0
              ? 'Add your first vegetarian canteen dish manually or load the 28-item starter catalog using the buttons above.'
              : 'Clear the search box or switch category tabs to view all live dishes.'}
          </p>
          {items.length === 0 && (
            <div className="pt-1">
              <Button type="button" onClick={openCreateModal}>
                <Plus className="h-4 w-4" />
                <span>Add Menu Item</span>
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => (
            <Card
              key={item.id}
              className="flex flex-col gap-4 p-4 xl:flex-row xl:items-center xl:justify-between"
            >
              <div className="flex items-start gap-4 min-w-0">
                <div className="w-24 shrink-0">
                  <MenuItemImage
                    src={item.imageUrl}
                    alt={item.name}
                    category={item.category}
                    unavailable={item.availabilityStatus === 'UNAVAILABLE'}
                  />
                </div>

                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-heading text-base font-bold">{item.name}</h2>
                    <span className="text-xs text-[var(--mealo-muted)]">
                      ({item.nameHi})
                    </span>
                    <Badge
                      variant={
                        item.availabilityStatus === 'AVAILABLE'
                          ? 'success'
                          : item.availabilityStatus === 'LIMITED'
                            ? 'warning'
                            : 'danger'
                      }
                    >
                      {item.availabilityStatus === 'LIMITED' &&
                      item.limitedQtyRemaining !== undefined
                        ? `LIMITED (${item.limitedQtyRemaining})`
                        : item.availabilityStatus}
                    </Badge>
                    {item.featured && (
                      <Badge variant="info">Featured Hero</Badge>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--mealo-muted)] tabular-nums">
                    <span>
                      <strong className="text-[#FF8A3D]">₹{item.price}</strong> ·{' '}
                      {item.category}
                    </span>
                    <span>
                      Type {item.prepType} ({getPrepTypeBadgeLabel(item.prepType)})
                    </span>
                    <span>{getPreBookingLabel(item.preBookingType)}</span>
                    <span>
                      Batch: {item.batchSize} / {item.batchTimeMinutes}m + {item.bufferMinutes}m buf
                    </span>
                    <span>Cap: {formatCapacityDisplay(item)}</span>
                    <span>Cancel: {formatCutoffDisplay(item)}</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant={item.featured ? 'accent' : 'outline'}
                  size="sm"
                  disabled={featuringId === item.id}
                  onClick={() => handleToggleFeatured(item)}
                >
                  {featuringId === item.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Star className="h-4 w-4" />
                  )}
                  <span>{item.featured ? 'Featured' : 'Feature Hero'}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openEditModal(item)}
                >
                  <Edit3 className="h-4 w-4" />
                  <span>Edit</span>
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={deletingId === item.id}
                  onClick={() => handleDelete(item)}
                >
                  {deletingId === item.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  <span>Delete</span>
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit Item Modal */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingItem ? `Edit ${editingItem.name}` : 'Add New Menu Item'}
            </DialogTitle>
            <DialogDescription>
              Configure vegetarian dish details, prep mode (A–D), batch timing, capacity, and cutoff rules.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="item-name">Item Name (EN)</Label>
                <Input
                  id="item-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
                {formErrors.name && (
                  <p className="text-xs text-[#EF4444]">{formErrors.name}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="item-name-hi">Item Name (Hindi)</Label>
                <Input
                  id="item-name-hi"
                  value={form.nameHi}
                  onChange={(e) => setForm({ ...form, nameHi: e.target.value })}
                />
                {formErrors.nameHi && (
                  <p className="text-xs text-[#EF4444]">{formErrors.nameHi}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="item-cat">Category</Label>
                <select
                  id="item-cat"
                  value={form.category}
                  onChange={(e) =>
                    setForm({ ...form, category: e.target.value as MenuCategory })
                  }
                  className="min-h-[44px] w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 text-sm"
                >
                  {MENU_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="item-price">Price (INR ₹)</Label>
                <Input
                  id="item-price"
                  type="number"
                  min={0}
                  max={10000}
                  value={form.price}
                  onChange={(e) =>
                    setForm({ ...form, price: Number(e.target.value) })
                  }
                />
                {formErrors.price && (
                  <p className="text-xs text-[#EF4444]">{formErrors.price}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="item-prep">Prep Type</Label>
                <select
                  id="item-prep"
                  value={form.prepType}
                  onChange={(e) =>
                    setForm({ ...form, prepType: e.target.value as PrepType })
                  }
                  className="min-h-[44px] w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 text-sm"
                >
                  <option value="A">A — Ready item (Instant)</option>
                  <option value="B">B — Fresh to order</option>
                  <option value="C">C — Batch prepared & held</option>
                  <option value="D">D — Advance booking only</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="item-prebook">Ordering Policy</Label>
                <select
                  id="item-prebook"
                  value={form.preBookingType}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      preBookingType: e.target.value as PreBookingType,
                    })
                  }
                  className="min-h-[44px] w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 text-sm"
                >
                  <option value="no">Instant counter item</option>
                  <option value="optional">Made fresh to order</option>
                  <option value="recommended">Popular · Order early</option>
                  <option value="required">Advance booking only</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="item-batch-size">Batch Size</Label>
                <Input
                  id="item-batch-size"
                  type="number"
                  min={1}
                  max={500}
                  value={form.batchSize}
                  onChange={(e) =>
                    setForm({ ...form, batchSize: Number(e.target.value) })
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="item-batch-time">Batch Time (min)</Label>
                <Input
                  id="item-batch-time"
                  type="number"
                  min={0}
                  max={240}
                  value={form.batchTimeMinutes}
                  onChange={(e) =>
                    setForm({ ...form, batchTimeMinutes: Number(e.target.value) })
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="item-buffer">Buffer (min)</Label>
                <Input
                  id="item-buffer"
                  type="number"
                  min={0}
                  max={120}
                  value={form.bufferMinutes}
                  onChange={(e) =>
                    setForm({ ...form, bufferMinutes: Number(e.target.value) })
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="item-cap-mode">Capacity Mode</Label>
                <select
                  id="item-cap-mode"
                  value={form.capacityMode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      capacityMode: e.target.value as CapacityMode,
                    })
                  }
                  className="min-h-[44px] w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 text-sm"
                >
                  <option value="slot">Queue Batch Capacity</option>
                  <option value="dailyLimit">Daily Limit (Advance)</option>
                  <option value="stock">Ready Stock</option>
                </select>
              </div>

              {form.capacityMode === 'dailyLimit' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="item-daily-limit">Daily Limit</Label>
                  <Input
                    id="item-daily-limit"
                    type="number"
                    min={1}
                    max={5000}
                    value={form.dailyLimit ?? form.slotCapacity}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        dailyLimit: Number(e.target.value),
                        slotCapacity: Number(e.target.value),
                      })
                    }
                  />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="item-slot-cap">Queue / Stock Capacity</Label>
                  <Input
                    id="item-slot-cap"
                    type="number"
                    min={1}
                    max={2000}
                    value={form.slotCapacity}
                    onChange={(e) =>
                      setForm({ ...form, slotCapacity: Number(e.target.value) })
                    }
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="item-cutoff-mode">Cancel Cutoff Mode</Label>
                <select
                  id="item-cutoff-mode"
                  value={form.cancelCutoffMode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cancelCutoffMode: e.target.value as CancelCutoffMode,
                      cancelCutoffMinutes:
                        e.target.value === 'instant' ? 0 : form.cancelCutoffMinutes,
                    })
                  }
                  className="min-h-[44px] w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 text-sm"
                >
                  <option value="minutes">Minutes before kitchen prep</option>
                  <option value="instant">Instant (No cutoff / ready)</option>
                </select>
              </div>

              {form.cancelCutoffMode === 'minutes' && (
                <div className="space-y-1.5">
                  <Label htmlFor="item-cutoff-min">Cancel Cutoff (min)</Label>
                  <Input
                    id="item-cutoff-min"
                    type="number"
                    min={0}
                    max={1440}
                    value={form.cancelCutoffMinutes}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        cancelCutoffMinutes: Number(e.target.value),
                      })
                    }
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="item-status">Availability Status</Label>
                <select
                  id="item-status"
                  value={form.availabilityStatus}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      availabilityStatus: e.target.value as AvailabilityStatus,
                    })
                  }
                  className="min-h-[44px] w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 text-sm"
                >
                  <option value="AVAILABLE">AVAILABLE</option>
                  <option value="LIMITED">LIMITED</option>
                  <option value="UNAVAILABLE">UNAVAILABLE</option>
                </select>
              </div>

              {form.availabilityStatus === 'LIMITED' && (
                <div className="space-y-1.5">
                  <Label htmlFor="item-limited-qty">Remaining Qty</Label>
                  <Input
                    id="item-limited-qty"
                    type="number"
                    min={0}
                    max={2000}
                    value={form.limitedQtyRemaining ?? 10}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        limitedQtyRemaining: Number(e.target.value),
                      })
                    }
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="item-keyword">Image Keyword</Label>
                <Input
                  id="item-keyword"
                  value={form.imageKeyword}
                  onChange={(e) =>
                    setForm({ ...form, imageKeyword: e.target.value })
                  }
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="item-image-url">Image URL</Label>
                <Input
                  id="item-image-url"
                  value={form.imageUrl}
                  onChange={(e) =>
                    setForm({ ...form, imageUrl: e.target.value })
                  }
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="item-desc">Description (EN)</Label>
                <Input
                  id="item-desc"
                  value={form.description ?? ''}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                />
              </div>

              <label className="flex items-center gap-2.5 text-sm font-medium sm:col-span-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.featured)}
                  onChange={(e) =>
                    setForm({ ...form, featured: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-[var(--mealo-border)] text-[#2F9E44]"
                />
                <span>Feature this dish on the landing page hero card</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <span>{editingItem ? 'Save Changes' : 'Create Item'}</span>
                )}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
