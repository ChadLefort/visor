// Migrations are imported as text, which Bun does natively and the Vite build through `sqlText`.
declare module '*.sql' {
  const text: string;
  export default text;
}
