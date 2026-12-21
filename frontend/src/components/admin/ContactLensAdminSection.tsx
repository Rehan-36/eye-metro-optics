import { useMemo, useState, type FormEvent } from 'react';
import { collection, deleteDoc, doc, serverTimestamp, setDoc, writeBatch, type DocumentData } from 'firebase/firestore';
import { CheckCircle2, Glasses, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { MediaUploadField } from '@/components/admin/MediaUploadField';
import { Button } from '@/components/ui/Button';
import {
  CONTACT_LENS_CATALOG_TYPE,
  CONTACT_LENS_STARTER_PRODUCTS,
  CONTACT_LENS_GROUP_OPTIONS,
  CONTACT_LENS_SUBTYPE_OPTIONS,
  contactLensFallbackSuppressionId,
  contactLensSubtypeKey,
  isContactLensGroup,
  isContactLensCatalogItem,
  mapContactLensRecord,
  type ContactLensGroup,
  type ContactLensProduct,
  type ContactLensSubType,
} from '@/lib/contact-lenses';
import { db } from '@/lib/firebase';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { formatInr } from '@/lib/utils';

interface ContactLensAdminRecord extends DocumentData {
  id: string;
  _collection: string;
}

interface ContactLensAdminSectionProps {
  loading: boolean;
  records: ContactLensAdminRecord[];
  search: string;
}

interface ContactLensDraft {
  contactLensCode: string;
  name: string;
  brand: string;
  description: string;
  contactLensGroup: ContactLensGroup;
  contactLensSubType: ContactLensSubType;
  priceInr: string;
  imageUrl: string;
  imageStoragePath: string;
  stockStatus: 'AVAILABLE' | 'UNAVAILABLE';
  published: boolean;
  isNewArrival: boolean;
  isBestSeller: boolean;
}

const EMPTY_DRAFT: ContactLensDraft = {
  contactLensCode: '',
  name: '',
  brand: '',
  description: '',
  contactLensGroup: 'CLEAR_CONTACTS',
  contactLensSubType: 'DISTANCE_POWER',
  priceInr: '',
  imageUrl: '',
  imageStoragePath: '',
  stockStatus: 'AVAILABLE',
  published: true,
  isNewArrival: true,
  isBestSeller: false,
};

function draftFromRecord(record: ContactLensAdminRecord): ContactLensDraft {
  const product = mapContactLensRecord(record);
  if (!product) return { ...EMPTY_DRAFT };
  return {
    contactLensCode: product.contactLensCode,
    name: product.name,
    brand: product.brand,
    description: product.description,
    contactLensGroup: product.contactLensGroup,
    contactLensSubType: product.contactLensSubType,
    priceInr: String(product.priceInr),
    imageUrl: product.imageUrl,
    imageStoragePath: product.imageStoragePath,
    stockStatus: product.stockStatus,
    published: product.published,
    isNewArrival: product.isNewArrival,
    isBestSeller: product.isBestSeller,
  };
}

function matchesSearch(product: ContactLensProduct, search: string): boolean {
  const term = search.trim().toLowerCase();
  return !term || [
    product.name,
    product.contactLensCode,
    product.brand,
    product.contactLensGroup,
    product.contactLensSubType,
  ].join(' ').toLowerCase().includes(term);
}

export function ContactLensAdminSection({ loading, records, search }: ContactLensAdminSectionProps) {
  const [editingRecord, setEditingRecord] = useState<ContactLensAdminRecord | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<ContactLensDraft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [imageUploading, setImageUploading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const allContactRecords = useMemo(() => records
    .filter(isContactLensCatalogItem)
    .map((record) => ({ record, product: mapContactLensRecord(record) }))
    .filter((entry): entry is { record: ContactLensAdminRecord; product: ContactLensProduct } => entry.product !== null)
    .sort((left, right) => left.product.name.localeCompare(right.product.name)),
  [records]);
  const contactRecords = useMemo(
    () => allContactRecords.filter((entry) => matchesSearch(entry.product, search)),
    [allContactRecords, search],
  );
  const hiddenStarterSubtypes = useMemo(() => records.flatMap((record) => {
    if (!isContactLensCatalogItem(record) || record.starterFallbackDisabled !== true) return [];
    const group = record.contactLensGroup;
    if (!isContactLensGroup(group)) return [];
    const subtype = CONTACT_LENS_SUBTYPE_OPTIONS[group]
      .find((option) => option.value === record.contactLensSubType);
    return subtype ? [{ record, group, subtype: subtype.value, label: subtype.label }] : [];
  }), [records]);
  const hiddenStarterKeys = useMemo(
    () => new Set(hiddenStarterSubtypes.map(({ group, subtype }) => contactLensSubtypeKey(group, subtype))),
    [hiddenStarterSubtypes],
  );
  const activeStarterProducts = useMemo(() => CONTACT_LENS_STARTER_PRODUCTS
    .filter((starter) => !hiddenStarterKeys.has(contactLensSubtypeKey(
      starter.contactLensGroup,
      starter.contactLensSubType,
    )))
    .filter((starter) => !allContactRecords.some(({ product }) => (
      product.published
      && product.priceInr > 0
      && product.contactLensGroup === starter.contactLensGroup
      && product.contactLensSubType === starter.contactLensSubType
    )))
    .filter((starter) => matchesSearch(starter, search)),
  [allContactRecords, hiddenStarterKeys, search]);

  const setField = <K extends keyof ContactLensDraft>(key: K, value: ContactLensDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const openNew = () => {
    setEditingRecord(null);
    setDraft({ ...EMPTY_DRAFT });
    setEditorOpen(true);
    setImageUploading(false);
    setError('');
    setNotice('');
  };

  const openEdit = (record: ContactLensAdminRecord) => {
    setEditingRecord(record);
    setDraft(draftFromRecord(record));
    setEditorOpen(true);
    setImageUploading(false);
    setError('');
    setNotice('');
  };

  const openStarterEditor = (product: ContactLensProduct) => {
    setEditingRecord(null);
    setDraft({
      contactLensCode: product.contactLensCode,
      name: product.name,
      brand: product.brand,
      description: product.description,
      contactLensGroup: product.contactLensGroup,
      contactLensSubType: product.contactLensSubType,
      priceInr: String(product.priceInr),
      imageUrl: product.imageUrl,
      imageStoragePath: product.imageStoragePath,
      stockStatus: product.stockStatus,
      published: true,
      isNewArrival: product.isNewArrival,
      isBestSeller: product.isBestSeller,
    });
    setEditorOpen(true);
    setImageUploading(false);
    setError('');
    setNotice('');
  };

  const closeEditor = () => {
    if (saving) return;
    setEditingRecord(null);
    setEditorOpen(false);
    setImageUploading(false);
    setError('');
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (imageUploading) {
      setError('Wait for the product image upload to finish before saving.');
      return;
    }
    const priceInr = Number(draft.priceInr);
    if (!draft.name.trim() || !Number.isFinite(priceInr) || priceInr < 1) {
      setError('Enter a product name and a valid price of at least ₹1.');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');
    const code = draft.contactLensCode.trim()
      || `CL-${Date.now().toString(36).toUpperCase()}`;
    const payload = {
      catalogType: CONTACT_LENS_CATALOG_TYPE,
      productType: CONTACT_LENS_CATALOG_TYPE,
      category: 'Contact Lenses',
      categoryName: 'Contact Lenses',
      contactLensCode: code,
      name: draft.name.trim(),
      brand: draft.brand.trim(),
      description: draft.description.trim(),
      contactLensGroup: draft.contactLensGroup,
      contactLensSubType: draft.contactLensSubType,
      priceInr,
      imageUrl: draft.imageUrl.trim(),
      imageStoragePath: draft.imageStoragePath.trim(),
      stockStatus: draft.stockStatus,
      published: draft.published,
      isNewArrival: draft.isNewArrival,
      isBestSeller: draft.isBestSeller,
      collections: [
        ...(draft.isNewArrival ? ['New Arrivals'] : []),
        ...(draft.isBestSeller ? ['Best Sellers'] : []),
      ],
      updatedAt: serverTimestamp(),
    };

    try {
      const batch = writeBatch(db);
      if (editingRecord) {
        batch.update(doc(db, editingRecord._collection, editingRecord.id), payload);
      } else {
        batch.set(doc(collection(db, 'products')), {
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
      const affectedSubtypes = new Map<string, { group: ContactLensGroup; subtype: ContactLensSubType }>();
      const previousProduct = editingRecord ? mapContactLensRecord(editingRecord) : null;
      if (previousProduct) {
        affectedSubtypes.set(
          contactLensSubtypeKey(previousProduct.contactLensGroup, previousProduct.contactLensSubType),
          { group: previousProduct.contactLensGroup, subtype: previousProduct.contactLensSubType },
        );
      }
      affectedSubtypes.set(
        contactLensSubtypeKey(draft.contactLensGroup, draft.contactLensSubType),
        { group: draft.contactLensGroup, subtype: draft.contactLensSubType },
      );
      for (const { group, subtype } of affectedSubtypes.values()) {
        batch.set(
          doc(db, 'products', contactLensFallbackSuppressionId(group, subtype)),
          {
            catalogType: CONTACT_LENS_CATALOG_TYPE,
            productType: CONTACT_LENS_CATALOG_TYPE,
            category: 'Contact Lenses',
            categoryName: 'Contact Lenses',
            contactLensGroup: group,
            contactLensSubType: subtype,
            starterFallbackDisabled: true,
            published: true,
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
      }
      await batch.commit();
      setNotice(editingRecord ? 'Contact lens product updated.' : 'Contact lens product added.');
      setEditingRecord(null);
      setEditorOpen(false);
      setDraft({ ...EMPTY_DRAFT });
    } catch (saveError) {
      logFirebaseError('Could not save Contact Lens catalog product', saveError);
      setError(formatFirebaseError(saveError, 'Contact lens product could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  const removeProduct = async (record: ContactLensAdminRecord, product: ContactLensProduct) => {
    if (!window.confirm(`Remove ${product.name} from the catalog?`)) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, record._collection, record.id));
      batch.set(doc(
        db,
        'products',
        contactLensFallbackSuppressionId(product.contactLensGroup, product.contactLensSubType),
      ), {
        catalogType: CONTACT_LENS_CATALOG_TYPE,
        productType: CONTACT_LENS_CATALOG_TYPE,
        category: 'Contact Lenses',
        categoryName: 'Contact Lenses',
        contactLensGroup: product.contactLensGroup,
        contactLensSubType: product.contactLensSubType,
        starterFallbackDisabled: true,
        published: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }, { merge: true });
      await batch.commit();
      setNotice(`${product.name} removed. The starter fallback for this sub-category is hidden.`);
    } catch (deleteError) {
      logFirebaseError(`Could not remove Contact Lens product ${record.id}`, deleteError);
      setError(formatFirebaseError(deleteError, 'Contact lens product could not be removed.'));
    } finally {
      setSaving(false);
    }
  };

  const hideStarter = async (product: ContactLensProduct) => {
    if (!window.confirm(`Hide the ${product.contactLensSubType.replace(/_/g, ' ')} starter fallback?`)) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await setDoc(
        doc(db, 'products', contactLensFallbackSuppressionId(product.contactLensGroup, product.contactLensSubType)),
        {
          catalogType: CONTACT_LENS_CATALOG_TYPE,
          productType: CONTACT_LENS_CATALOG_TYPE,
          category: 'Contact Lenses',
          categoryName: 'Contact Lenses',
          contactLensGroup: product.contactLensGroup,
          contactLensSubType: product.contactLensSubType,
          starterFallbackDisabled: true,
          published: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      setNotice('Starter fallback hidden from the storefront.');
    } catch (hideError) {
      logFirebaseError('Could not hide Contact Lens starter fallback', hideError);
      setError(formatFirebaseError(hideError, 'The starter fallback could not be hidden.'));
    } finally {
      setSaving(false);
    }
  };

  const restoreStarter = async (group: ContactLensGroup, subtype: ContactLensSubType) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await deleteDoc(doc(db, 'products', contactLensFallbackSuppressionId(group, subtype)));
      setNotice('Starter fallback restored on the storefront.');
    } catch (restoreError) {
      logFirebaseError('Could not restore Contact Lens starter fallback', restoreError);
      setError(formatFirebaseError(restoreError, 'The starter fallback could not be restored.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mt-5 overflow-hidden rounded-2xl border border-[#E9E4DC] bg-white shadow-[0_6px_24px_-18px_rgba(20,20,19,0.25)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEE9E1] px-4 py-4 sm:px-5">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F5EEE5] text-[#80643A]">
            <Glasses className="h-4 w-4" />
          </span>
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#25241F]">Contact lenses &amp; accessories</h2>
            <p className="mt-0.5 text-xs text-[#77736B]">Catalog products appear on the Contact Lenses storefront when published.</p>
          </div>
        </div>
        <Button onClick={openNew} size="sm"><Plus className="h-3.5 w-3.5" /> Add Contact Lens</Button>
      </div>

      {notice ? <p className="mx-4 mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 sm:mx-5" role="status">{notice}</p> : null}
      {error && !editorOpen ? <p className="mx-4 mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 sm:mx-5" role="alert">{error}</p> : null}
      {hiddenStarterSubtypes.length ? (
        <div className="mx-4 mt-4 rounded-xl border border-[#EAE5DC] bg-[#FAF8F5] p-3 sm:mx-5">
          <h3 className="text-xs font-semibold text-[#4A4842]">Hidden starter fallbacks</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {hiddenStarterSubtypes.map(({ record, group, subtype, label }) => (
              <button
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E5DFD5] bg-white px-3 py-1.5 text-[10px] font-medium text-[#4A4842] hover:bg-[#F8F6F2] disabled:opacity-50"
                disabled={saving}
                key={record.id}
                onClick={() => void restoreStarter(group, subtype)}
                type="button"
              >
                <RotateCcw className="h-3 w-3" /> Restore {label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {loading ? <div className="p-5 text-sm text-[#77736B]">Loading catalog products...</div> : contactRecords.length ? (
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
          {contactRecords.map(({ record, product }) => (
            <article className="overflow-hidden rounded-xl border border-[#EAE5DC] bg-white" key={record.id}>
              <div className="flex gap-3 p-3">
                <div className="h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-[#F5F2ED]">
                  {product.imageUrl ? (
                    <img alt={product.name} className="h-full w-full object-contain p-1" loading="lazy" src={product.imageUrl} />
                  ) : <div className="flex h-full items-center justify-center text-[#A49E92]"><Glasses className="h-6 w-6" /></div>}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-[#99794B]">
                      {product.contactLensCode || product.contactLensGroup}
                    </span>
                    <span className={`rounded-full px-2 py-1 text-[9px] font-semibold ${
                      product.published ? 'bg-emerald-50 text-emerald-800' : 'bg-[#F1EFEA] text-[#77736B]'
                    }`}>
                      {product.published ? 'Live' : 'Draft'}
                    </span>
                  </div>
                  <h3 className="mt-1 truncate font-serif text-base font-semibold text-[#25241F]">{product.name}</h3>
                  <p className="mt-1 truncate text-[10px] text-[#77736B]">
                    {CONTACT_LENS_GROUP_OPTIONS.find((option) => option.value === product.contactLensGroup)?.label}
                    {' · '}
                    {CONTACT_LENS_SUBTYPE_OPTIONS[product.contactLensGroup]
                      .find((option) => option.value === product.contactLensSubType)?.label}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-[#25241F]">{formatInr(product.priceInr)}</p>
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-[#F0ECE5] px-3 py-2">
                <span className="inline-flex items-center gap-1 text-[10px] text-[#77736B]">
                  <CheckCircle2 className="h-3 w-3" /> {product.stockStatus === 'AVAILABLE' ? 'Available' : 'Unavailable'}
                </span>
                <div className="flex items-center gap-1.5">
                  <button className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#E5DFD5] px-3 text-[11px] font-semibold text-[#4A4842] hover:bg-[#F8F6F2]" onClick={() => openEdit(record)} type="button">
                    <Pencil className="h-3 w-3" /> Edit
                  </button>
                  <button className="inline-flex h-8 items-center gap-1.5 rounded-full border border-rose-200 px-3 text-[11px] font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50" disabled={saving} onClick={() => void removeProduct(record, product)} type="button">
                    <Trash2 className="h-3 w-3" /> Delete
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="p-5 text-sm text-[#77736B]">
          {search ? 'No contact lens catalog items match this search.' : 'No contact lens products have been added yet.'}
        </div>
      )}
      {!loading && activeStarterProducts.length ? (
        <div className="border-t border-[#EEE9E1] px-4 py-4 sm:px-5">
          <h3 className="font-serif text-lg font-semibold text-[#25241F]">Starter fallbacks</h3>
          <p className="mt-1 text-xs text-[#77736B]">These priced local fallbacks remain available until an Admin-managed product is configured. Customize one to save an editable Firestore catalog item.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {activeStarterProducts.map((starter) => {
              const label = CONTACT_LENS_SUBTYPE_OPTIONS[starter.contactLensGroup]
                .find((option) => option.value === starter.contactLensSubType)?.label ?? starter.name;
              return (
                <div className="flex flex-wrap items-center gap-1.5 rounded-full border border-[#E5DFD5] bg-white px-2 py-1" key={starter.id}>
                  <span className="px-1 text-[10px] font-medium text-[#4A4842]">
                    {label} · {formatInr(starter.priceInr)}
                  </span>
                  <button
                    className="inline-flex items-center gap-1 rounded-full bg-[#F5EEE5] px-2.5 py-1 text-[10px] font-semibold text-[#5D4635] hover:bg-[#EEE2D4]"
                    onClick={() => openStarterEditor(starter)}
                    type="button"
                  >
                    <Pencil className="h-3 w-3" /> Customize
                  </button>
                  <button
                    className="inline-flex items-center gap-1 rounded-full border border-rose-200 px-2.5 py-1 text-[10px] font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
                    disabled={saving}
                    onClick={() => void hideStarter(starter)}
                    type="button"
                  >
                    <Trash2 className="h-3 w-3" /> Hide
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {editorOpen ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#141413]/60 p-3 backdrop-blur-sm sm:p-6">
          <form className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-[#E4DED5] bg-[#FAF7F2] shadow-[0_24px_70px_-36px_rgba(20,20,19,0.45)]" onSubmit={(event) => void save(event)}>
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[#E9E4DC] bg-[#FAF8F5] px-4 py-3 sm:px-5">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#96774A]">Contact lens catalog</p>
                <h2 className="mt-1 font-serif text-2xl font-semibold text-[#1D1C19]">{editingRecord ? 'Edit product' : 'Add a product'}</h2>
              </div>
              <button aria-label="Close contact lens editor" className="rounded-full p-2 text-[#77736B] hover:bg-[#EFEBE4]" disabled={saving} onClick={closeEditor} type="button">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              {error ? <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800" role="alert">{error}</p> : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1.5 text-xs font-medium text-[#504D46]">
                  Category
                  <input className="h-10 w-full rounded-xl border border-[#E4DED5] bg-[#F5F2ED] px-3 text-sm text-[#77736B]" readOnly value="Contact Lenses" />
                </label>
                <label className="space-y-1.5 text-xs font-medium text-[#504D46]">
                  Product name *
                  <input className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm" onChange={(event) => setField('name', event.target.value)} required value={draft.name} />
                </label>
                <label className="space-y-1.5 text-xs font-medium text-[#504D46]">
                  Product code
                  <input className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm" onChange={(event) => setField('contactLensCode', event.target.value)} placeholder="Auto-generated if blank" value={draft.contactLensCode} />
                </label>
                <label className="space-y-1.5 text-xs font-medium text-[#504D46]">
                  Price (₹) *
                  <input className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm" min="1" onChange={(event) => setField('priceInr', event.target.value)} required type="number" value={draft.priceInr} />
                </label>
                <label className="space-y-1.5 text-xs font-medium text-[#504D46]">
                  Brand
                  <input className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm" onChange={(event) => setField('brand', event.target.value)} value={draft.brand} />
                </label>
                <label className="space-y-1.5 text-xs font-medium text-[#504D46]">
                  Lens group *
                  <select
                    className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm"
                    onChange={(event) => {
                      const nextGroup = event.target.value;
                      if (!isContactLensGroup(nextGroup)) return;
                      setDraft((current) => ({
                        ...current,
                        contactLensGroup: nextGroup,
                        contactLensSubType: CONTACT_LENS_SUBTYPE_OPTIONS[nextGroup][0].value,
                      }));
                    }}
                    value={draft.contactLensGroup}
                  >
                    {CONTACT_LENS_GROUP_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
                <label className="space-y-1.5 text-xs font-medium text-[#504D46]">
                  Product type *
                  <select
                    className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm"
                    onChange={(event) => {
                      const nextSubtype = CONTACT_LENS_SUBTYPE_OPTIONS[draft.contactLensGroup]
                        .find((option) => option.value === event.target.value);
                      if (nextSubtype) setField('contactLensSubType', nextSubtype.value);
                    }}
                    value={draft.contactLensSubType}
                  >
                    {CONTACT_LENS_SUBTYPE_OPTIONS[draft.contactLensGroup].map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
                <label className="space-y-1.5 text-xs font-medium text-[#504D46]">
                  Availability
                  <select className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm" onChange={(event) => setField('stockStatus', event.target.value as ContactLensDraft['stockStatus'])} value={draft.stockStatus}>
                    <option value="AVAILABLE">Available</option>
                    <option value="UNAVAILABLE">Unavailable</option>
                  </select>
                </label>
                <div className="space-y-2 pt-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-[#504D46]">
                    <input checked={draft.published} className="h-4 w-4 accent-[#80643A]" onChange={(event) => setField('published', event.target.checked)} type="checkbox" />
                    Publish on storefront
                  </label>
                  <label className="flex items-center gap-2 text-xs font-medium text-[#504D46]">
                    <input checked={draft.isNewArrival} className="h-4 w-4 accent-[#80643A]" onChange={(event) => setField('isNewArrival', event.target.checked)} type="checkbox" />
                    New Arrival
                  </label>
                  <label className="flex items-center gap-2 text-xs font-medium text-[#504D46]">
                    <input checked={draft.isBestSeller} className="h-4 w-4 accent-[#80643A]" onChange={(event) => setField('isBestSeller', event.target.checked)} type="checkbox" />
                    Best Seller
                  </label>
                </div>
                <label className="space-y-1.5 text-xs font-medium text-[#504D46] sm:col-span-2">
                  Description
                  <textarea className="min-h-20 w-full rounded-xl border border-[#E4DED5] bg-white px-3 py-2 text-sm" onChange={(event) => setField('description', event.target.value)} value={draft.description} />
                </label>
                <div className="sm:col-span-2">
                  <MediaUploadField
                    allowExternalUrl
                    folder="contact-lenses"
                    kind="image"
                    label="Product image"
                    onChange={(url, storagePath) => setDraft((current) => ({ ...current, imageUrl: url, imageStoragePath: storagePath }))}
                    onUploadStatus={(status, message) => {
                      setImageUploading(status === 'processing');
                      if (status === 'failed') {
                        setError(message || 'The product image upload failed.');
                      } else if (status === 'complete') {
                        setError('');
                      }
                    }}
                    storagePath={draft.imageStoragePath}
                    url={draft.imageUrl}
                  />
                </div>
              </div>
            </div>
            <div className="flex shrink-0 justify-end gap-2 border-t border-[#E9E4DC] bg-[#FAF8F5] px-4 py-3 sm:px-5">
              <Button disabled={saving} onClick={closeEditor} type="button" variant="outline">Cancel</Button>
              <Button disabled={saving || imageUploading} type="submit">
                {saving ? 'Saving...' : imageUploading ? 'Uploading image...' : 'Save product'}
              </Button>
            </div>
          </form>
        </div>
      ) : null}
    </section>
  );
}
