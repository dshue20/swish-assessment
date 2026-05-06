import { useState, useEffect } from 'react';
import { Market, Filters } from '../types';
import { api } from '../services/api';

export const useMarkets = () => {
  const [markets, setMarkets] = useState<Market[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingToggles, setPendingToggles] = useState<Set<number>>(new Set());

  const fetchMarkets = async (filters?: Partial<Filters>) => {
    try {
      setLoading(true);
      setError(null);

      const cleanFilters = filters
        ? Object.fromEntries(Object.entries(filters).filter(([_, v]) => v && v !== ''))
        : {};

      const result = await api.getMarkets(cleanFilters);
      setMarkets(result.data);
    } catch (err) {
      console.error('Error fetching markets:', err);
      setError('Failed to fetch markets');
    } finally {
      setLoading(false);
    }
  };

  const toggleSuspension = async (marketId: number) => {
    const market = markets.find((m) => m.id === marketId);
    if (!market) return;

    let newManualSuspension: boolean | null;
    let optimisticSuspended: boolean;

    if (market.manual_suspension !== null) {
      // Remove the manual override
      newManualSuspension = null;
      // Need to compute what the effective state would be without override
      // For optimistic update, we'll approximate it (server will compute the real value)
      optimisticSuspended = market.market_suspended === 1;
    } else {
      // Set manual override to opposite of current effective state
      newManualSuspension = !market.is_suspended;
      optimisticSuspended = !market.is_suspended;
    }

    // Update UI immediately (optimistic update)
    setMarkets((prev) =>
      prev.map((m) =>
        m.id === marketId
          ? { ...m, manual_suspension: newManualSuspension === null ? null : newManualSuspension ? 1 : 0, is_suspended: optimisticSuspended }
          : m
      )
    );

    setPendingToggles((prev) => new Set(prev).add(marketId));
    try {
      await api.updateManualSuspension(marketId, newManualSuspension);
    } catch (err) {
      console.error('Error updating manual override:', err);
      // Revert on failure
      setMarkets((prev) =>
        prev.map((m) =>
          m.id === marketId
            ? { ...m, manual_suspension: market.manual_suspension, is_suspended: market.is_suspended }
            : m
        )
      );
    } finally {
      setPendingToggles((prev) => {
        const next = new Set(prev);
        next.delete(marketId);
        return next;
      });
    }
  };

  useEffect(() => {
    fetchMarkets();
  }, []);

  return { markets, loading, error, pendingToggles, fetchMarkets, toggleSuspension };
};
