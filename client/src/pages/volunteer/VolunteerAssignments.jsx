import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Bike, MapPin, PackageCheck, Star } from 'lucide-react';
import Pagination from '../../components/Pagination';
import { LoadingBlock, EmptyState, ErrorNotice } from '../../components/ui';
import { dispatchVolunteerAPI } from '../../services/dispatchApi';
import { getApiErrorMessage } from '../../services/api';
import { formatDateTime, formatQuantity } from '../../utils/format';
import { assignmentStateLabel, assignmentStateTone } from '../../utils/geo';

/** Full assignment history with the recorded timeline. */
export default function VolunteerAssignments() {
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await dispatchVolunteerAPI.assignments({ page, limit: 10, ...(status ? { status } : {}) });
      setData(res.data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load your delivery history.'));
    } finally {
      setLoading(false);
    }
  }, [page, status]);

  useEffect(() => {
    load();
  }, [load]);

  const assignments = data?.assignments || [];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 m-0">Delivery history</h1>
          <p className="text-sm text-slate-500 m-0">Every offer you accepted, with its final status and timeline.</p>
        </div>
        <Link to="/volunteer/live" className="btn btn-sm btn-outline no-underline">
          <ArrowLeft size={15} /> Live dashboard
        </Link>
      </div>

      <div className="card p-3 flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-500 px-1">Filter:</span>
        {[
          ['', 'All'],
          ['delivered', 'Delivered'],
          ['picked_up,on_the_way', 'In progress'],
          ['cancelled,expired,rejected', 'Closed'],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`btn btn-sm ${status === value ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => {
              setStatus(value);
              setPage(1);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingBlock label="Loading delivery history…" />
      ) : error ? (
        <ErrorNotice message={error} onRetry={load} />
      ) : assignments.length === 0 ? (
        <EmptyState
          icon={<Bike size={28} />}
          title="No deliveries in this view"
          description="Accept a live delivery request and it will appear here with its full timeline."
          action={<Link to="/volunteer/live" className="btn btn-primary no-underline">Find a delivery</Link>}
        />
      ) : (
        <div className="space-y-3">
          {assignments.map((a) => (
            <div key={a._id} className="card p-5">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base font-bold text-slate-900 m-0">{a.donationId?.foodName || 'Food delivery'}</h2>
                    <span className={`badge ${assignmentStateTone(a.status)}`}>{assignmentStateLabel(a.status)}</span>
                  </div>
                  <p className="text-sm text-slate-500 m-0 mt-0.5">
                    {a.donationId?.category || 'Food'}
                    {a.donationId?.quantity ? ` · ${formatQuantity(a.donationId.quantity, a.donationId.unit)}` : ''}
                    {' · '}{formatDateTime(a.createdAt)}
                  </p>
                </div>
                <div className="text-right text-xs text-slate-500">
                  <p className="m-0">{a.distanceKm ? `${a.distanceKm} km` : 'Distance not recorded'}</p>
                  <p className="m-0">{a.etaMinutes ? `ETA ${a.etaMinutes} min` : ''}</p>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-2 mt-3 text-sm">
                <p className="m-0 flex items-start gap-2"><MapPin size={15} className="text-primary mt-0.5 shrink-0" /><span><strong>Pickup:</strong> {a.pickup?.address || '—'}</span></p>
                <p className="m-0 flex items-start gap-2"><MapPin size={15} className="text-accent mt-0.5 shrink-0" /><span><strong>Delivered to:</strong> {a.dropoff?.address || a.ngoId?.organizationName || '—'}</span></p>
              </div>

              <div className="flex items-center gap-4 flex-wrap mt-3 pt-3 border-t border-line text-xs text-slate-500">
                {a.acceptedAt ? <span className="flex items-center gap-1"><PackageCheck size={13} /> Accepted {formatDateTime(a.acceptedAt)}</span> : null}
                {a.pickedUpAt ? <span>Picked up {formatDateTime(a.pickedUpAt)}</span> : null}
                {a.deliveredAt ? <span className="text-emerald-700">Delivered {formatDateTime(a.deliveredAt)}</span> : null}
                {a.assignedBy === 'ADMIN' ? <span className="badge badge-neutral">Assigned by admin</span> : null}
                {a.status === 'delivered' ? <span className="flex items-center gap-1 text-amber-600"><Star size={13} /> Completed</span> : null}
                <Link to={`/donations/${a.donationId?._id || a.donationId}`} className="link no-underline ml-auto">
                  Donation details
                </Link>
              </div>

              {a.cancellationReason ? <p className="text-xs text-red-600 mt-2 m-0">Reason: {a.cancellationReason}</p> : null}
            </div>
          ))}
          <Pagination pagination={data.pagination} onChange={setPage} />
        </div>
      )}
    </div>
  );
}
