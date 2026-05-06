import React from 'react';
import { Market } from '../types';

interface Props {
  markets: Market[];
  loading: boolean;
}

export const MarketStats: React.FC<Props> = ({ markets, loading }) => {
  const total = markets.length;
  const suspended = markets.filter((m) => m.is_suspended).length;
  const active = total - suspended;

  return (
    <div className="stats-container">
      <div className="stat-card">
        <span className="stat-label">Total Markets</span>
        <span className="stat-value">{loading ? '—' : total}</span>
      </div>
      <div className="stat-card">
        <span className="stat-label">Active</span>
        <span className="stat-value stat-value--active">{loading ? '—' : active}</span>
      </div>
      <div className="stat-card">
        <span className="stat-label">Suspended</span>
        <span className="stat-value stat-value--suspended">{loading ? '—' : suspended}</span>
      </div>
      {loading && <span className="stat-loading">Updating…</span>}
    </div>
  );
};
