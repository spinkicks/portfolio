/**
 * Test switch `?noParallelCompile=1`: the koi and terrarium workers behave as in a browser without
 * `KHR_parallel_shader_compile` (Firefox): the extension is not offered, so program links are
 * waited for instead of polled. Read once on the page and passed in the workers' init message.
 * Inert without the parameter.
 */

/** Main thread: is the switch on? */
export function noParallelCompileRequested(): boolean {
  try {
    const search = (globalThis as { location?: { search?: string } }).location?.search ?? "";
    return new URLSearchParams(search).get("noParallelCompile") === "1";
  } catch {
    return false;
  }
}

/** Worker: call before the first `getContext`. Every context the canvas hands out hides the extension. */
export function hideParallelCompileOn(target: object): void {
  const canvas = target as { getContext: (type: string, attributes?: unknown) => unknown };
  const original = canvas.getContext.bind(canvas);
  canvas.getContext = (type: string, attributes?: unknown) => {
    const gl = original(type, attributes) as {
      getExtension?: (name: string) => unknown;
      getSupportedExtensions?: () => string[] | null;
    } | null;
    if (gl && typeof gl.getExtension === "function") {
      const getExtension = gl.getExtension.bind(gl);
      gl.getExtension = (name: string) =>
        name === "KHR_parallel_shader_compile" ? null : getExtension(name);
      if (typeof gl.getSupportedExtensions === "function") {
        const supported = gl.getSupportedExtensions.bind(gl);
        gl.getSupportedExtensions = () =>
          supported()?.filter((n) => n !== "KHR_parallel_shader_compile") ?? null;
      }
    }
    return gl;
  };
}
