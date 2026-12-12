import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, CheckCircle2, XCircle, Eye } from 'lucide-react';
import StatusBadge from '../../components/StatusBadge';
import Pagination from '../../components/Pagination';
import { LoadingBlock, ErrorNotice, EmptyState } from '../../components/ui';
import { adminApi } from '../../services/adminApi';
import { getApiErrorMessage, resolveImageUrl } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { formatDateTime, formatQuantity, isPast, timeLeft } from '../../utils/format';

/** Donation Verification: the queue of listings still waiting for review. */
export default function AdminVerification() {
  const toast = useToast();
  const [queue, setQueue] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [selected, setSelected] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminApi.donations({ verificationStatus: 'PENDING', page, limit: 10, sort: 'deadline', includeExpired: 'true' });
      const items = res.data.donations.filter((d) => !['REJECTED', 'CANCELLED', 'COMPLETED'].includes(d.status));
      setQueue(items);
      setPagination(res.data.pagination);
      setSelected((current) => current || items[0] || null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the verification queue.'));
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    load();
  }, [load]);

  const decide = async (type) => {
    if (!selected || busy) return;
    if (type === 'reject' && !note.trim()) {
      toast.error('Enter a rejection reason first.');
      return;
    }
    setBusy(true);
    try {
      if (type === 'verify') {
        await adminApi.verifyDonation(selected._id, note);
        toast.success('Donation verified. The donor has been notified.');
      } else {
        await adminApi.rejectDonation(selected._id, note);
        toast.success('Donation rejected. The donor has been notified.');
      }
      setNote('');
      setSelected(null);
      load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'The operation failed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 m-0">Donation Verification</h1>
        <p className="text-sm text-slate-500 m-0">Check each new listing before an NGO accepts it.</p>
      </div>

      <div className="alert alert-warning">
        <p className="text-sm m-0">
          Verification checks quantity, timing and pickup details. It is <strong>not</strong> a guarantee that the food is
          safe. Always follow local food-handling and safety rules.
        </p>
      </div>

      {loading ? (
        <LoadingBlock label="Loading donation verification queue…" />
      ) : error ? (
        <ErrorNotice message={error} onRetry={load} />
      ) : queue.length === 0 ? (
        <EmptyState icon={<ShieldCheck size={28} />} title="Nothing to verify" description="Every submitted donation has been reviewed." />
      ) : (
        <div className="grid gap-5 lg:grid-cols-5">
          {/* Queue */}
          <div className="lg:col-span-2 space-y-3">
            {queue.map((d) => (
              <button
                key={d._id}
                type="button"
                onClick={() => { setSelected(d); setNote(''); }}
                className={`admin-panel w-full text-left transition ${selected?._id === d._id ? 'ring-2 ring-emerald-400' : 'hover:shadow-md'}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-slate-800 m-0">{d.foodName}</p>
                    <p className="text-xs text-slate-500 m-0">{d.category} · {formatQuantity(d.quantity, d.unit)}</p>
                    <p className="text-xs text-slate-500 m-0">{d.donorId?.name || 'Donor'} · {d.city}</p>
                  </div>
                  <span className={`badge ${isPast(d.safeConsumptionDeadline) ? 'badge-danger' : 'badge-warning'}`}>
                    {timeLeft(d.safeConsumptionDeadline) || 'No deadline'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 m-0 mt-2">Submitted {formatDateTime(d.createdAt)}</p>
              </button>
            ))}
            <Pagination pagination={pagination} onChange={setPage} />
          </div>

          {/* Review panel */}
          <div className="lg:col-span-3">
            {selected ? (
              <div className="admin-panel space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900 m-0">{selected.foodName}</h2>
                    <p className="text-sm text-slate-500 m-0">{selected.category} · {selected.foodClassification}</p>
                  </div>
                  <StatusBadge status={selected.status} />
                </div>

                {selected.imageUrl ? (
                  <img src={resolveImageUrl(selected.imageUrl)} alt={selected.foodName} className="rounded-xl w-full max-h-56 object-cover" />
                ) : (
                  <p className="text-xs text-slate-400 m-0">No food image was uploaded.</p>
                )}

                <dl className="grid gap-3 sm:grid-cols-2 text-sm">
                  <Field label="Quantity" value={formatQuantity(selected.quantity, selected.unit)} />
                  <Field label="Servings note" value={selected.unit === 'Servings' ? `${selected.quantity} servings` : `${selected.quantity} ${selected.unit}`} />
                  <Field label="Preparation" value={formatDateTime(selected.preparationDate)} />
                  <Field label="Safe until" value={formatDateTime(selected.safeConsumptionDeadline)} />
                  <Field label="Pickup address" value={selected.pickupAddress} />
                  <Field label="City" value={selected.city} />
                  <Field label="Contact" value={`${selected.contactName} · ${selected.contactPhone}`} />
                  <Field label="Storage" value={selected.storageInformation || '—'} />
                  <Field label="Description" value={selected.description || '—'} />
                </dl>

                <div>
                  <label className="field-label" htmlFor="verificationNote">Reviewer note (required to reject)</label>
                  <textarea
                    id="verificationNote"
                    className="textarea"
                    placeholder="e.g. Details confirmed. Keep the food refrigerated until pickup."
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn btn-primary" onClick={() => decide('verify')} disabled={busy}>
                    <CheckCircle2 size={15} /> {busy ? 'Working…' : 'Approve & verify'}
                  </button>
                  <button type="button" className="btn btn-danger" onClick={() => decide('reject')} disabled={busy || !note.trim()}>
                    <XCircle size={15} /> Reject listing
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => adminApi.donation(selected._id).then((res) => setSelected(res.data.donation)).catch(() => toast.error('Could not refresh this record.'))}
                  >
                    <Eye size={15} /> Refresh details
                  </button>
                </div>
              </div>
            ) : (
              <EmptyState icon={<ShieldCheck size={28} />} title="Select a donation" description="Pick a listing on the left to review it." />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, value }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="m-0 text-slate-700 break-words">{value}</dd>
    </div>
  );
}
