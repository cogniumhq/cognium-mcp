export interface Row {
  readonly id: number;
  readonly title: string;
}

export const db = {
  query(sql: string, done: (err: Error | null, rows: Row[]) => void): void {
    done(null, sql.length > 0 ? [] : []);
  },
};
