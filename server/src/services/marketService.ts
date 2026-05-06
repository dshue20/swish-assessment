import { getPool } from '../config/database';
import { MarketWithDetails } from '../types';

const pool = getPool();

// Shared SELECT + FROM that computes low/high and suspension in SQL,
// replacing the original N+1 pattern (one query per market for low/high,
// plus up to 3 more per market for suspension logic).
const BASE_QUERY = `
  SELECT
    m.*,
    p.name AS player_name,
    p.team_nickname,
    p.team_abbr,
    p.position,
    st.name AS stat_type_name,
    COALESCE(agg.low_line, m.line) AS low_line,
    COALESCE(agg.high_line, m.line) AS high_line,
    CASE
      WHEN m.manual_suspension IS NOT NULL THEN m.manual_suspension
      WHEN m.market_suspended = 1 THEN 1
      WHEN opt.line IS NULL THEN 1
      WHEN opt.under_odds <= 0.4 AND opt.over_odds <= 0.4 AND opt.push_odds <= 0.4 THEN 1
      ELSE 0
    END AS is_suspended_raw
  FROM markets m
  JOIN players p ON m.player_id = p.id
  JOIN stat_types st ON m.stat_type_id = st.id
  LEFT JOIN (
    SELECT player_id, stat_type_id,
      MIN(line) AS low_line,
      MAX(line) AS high_line
    FROM alternates
    GROUP BY player_id, stat_type_id
  ) agg ON m.player_id = agg.player_id AND m.stat_type_id = agg.stat_type_id
  LEFT JOIN alternates opt
    ON m.player_id = opt.player_id
    AND m.stat_type_id = opt.stat_type_id
    AND opt.line = m.line
`;

function toMarket(row: any): MarketWithDetails {
  return { ...row, is_suspended: Boolean(row.is_suspended_raw) };
}

export class MarketService {
  async getAllMarketsWithDetails(): Promise<MarketWithDetails[]> {
    const [rows] = await pool.execute(`${BASE_QUERY} ORDER BY p.name, st.name`);
    return (rows as any[]).map(toMarket);
  }

  async getFilteredMarkets(filters: {
    position?: string;
    statType?: string;
    suspensionStatus?: string;
    search?: string;
  }): Promise<MarketWithDetails[]> {
    let query = `${BASE_QUERY} WHERE 1=1`;
    const params: any[] = [];

    if (filters.position) {
      query += ' AND p.position = ?';
      params.push(filters.position);
    }

    if (filters.statType) {
      query += ' AND st.name = ?';
      params.push(filters.statType);
    }

    if (filters.search) {
      query += ' AND (p.name LIKE ? OR p.team_nickname LIKE ?)';
      params.push(`%${filters.search}%`, `%${filters.search}%`);
    }

    query += ' ORDER BY p.name, st.name';

    const [rows] = await pool.execute(query, params);
    const markets = (rows as any[]).map(toMarket);

    if (filters.suspensionStatus) {
      const want = filters.suspensionStatus === 'suspended';
      return markets.filter((m) => m.is_suspended === want);
    }

    return markets;
  }

  async updateManualSuspension(marketId: number, suspended: boolean | null): Promise<boolean> {
    const query = 'UPDATE markets SET manual_suspension = ? WHERE id = ?';
    const value = suspended === null ? null : Number(suspended);
    const [result] = await pool.execute(query, [value, marketId]);
    return (result as any).affectedRows > 0;
  }
}
