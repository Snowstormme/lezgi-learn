declare module './.open-next/worker.js' {
  const worker: {
    fetch(request: Request, env: Record<string, unknown>, ctx: unknown): Promise<Response>;
  };
  export default worker;
}
