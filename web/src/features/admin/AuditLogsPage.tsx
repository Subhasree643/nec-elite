import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, PaginationControls, StateView } from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

export function AuditLogsPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  const logsQuery = useQuery({
    queryKey: ['audit-logs', page, search],
    queryFn: () =>
      apiClient.listAuditLogs({ page, limit: 20, search: search || undefined }),
  });

  return (
    <Card title="Platform Audit Logs">
      <div className="toolbar">
        <input
          placeholder="Filter by action or entity..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </div>

      <StateView
        loading={logsQuery.isLoading}
        error={logsQuery.error}
        empty={logsQuery.data?.data.length === 0}
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Role</th>
                <th>Action</th>
                <th>Entity</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {logsQuery.data?.data.map((log) => (
                <tr key={log.id}>
                  <td>{new Date(log.createdAt).toLocaleString()}</td>
                  <td>{log.actorName ?? 'System'}</td>
                  <td>{log.actorRole ?? '—'}</td>
                  <td>
                    <code>{log.action}</code>
                  </td>
                  <td>
                    {log.entityType}#{log.entityId}
                  </td>
                  <td>
                    <code>{JSON.stringify(log.details)}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationControls pagination={logsQuery.data?.pagination} onPageChange={setPage} />
      </StateView>
    </Card>
  );
}
