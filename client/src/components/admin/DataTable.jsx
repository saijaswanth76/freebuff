import { LoadingBlock, EmptyState, ErrorNotice } from '../ui';

/**
 * Table shell that guarantees a loading state, an empty state and an error
 * state for every admin list, so no page ever shows a blank table.
 */
export default function DataTable({
  columns,
  rows,
  loading = false,
  error = '',
  onRetry = null,
  emptyIcon = null,
  emptyTitle = 'No records found',
  emptyDescription = 'Adjust the filters and try again.',
  rowKey = (row) => row._id,
  loadingLabel = 'Loading records…',
}) {
  if (loading) return <LoadingBlock label={loadingLabel} />;
  if (error) return <ErrorNotice message={error} onRetry={onRetry} />;
  if (!rows || rows.length === 0) {
    return <EmptyState icon={emptyIcon} title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <div className="table-shell">
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key || col.header} className={col.headerClassName || ''}>
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((col) => (
                <td key={col.key || col.header} className={col.className || ''}>
                  {col.render ? col.render(row) : row[col.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
