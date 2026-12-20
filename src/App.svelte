<script lang="ts">
  import { onMount } from "svelte";
  import type { coffee } from "./coffee";

  let heading: HTMLHeadingElement;
  let canvas: HTMLCanvasElement;
  let surface: ReturnType<typeof coffee>;
  let hinted = $state(false);
  let loading = $state(false);
  let interactive = $state(false);

  onMount(() => {
    const context = canvas.getContext("webgl2", { alpha: true });
    if (!context) return;

    loading = true;
    let disposed = false;
    import("./coffee").then(({ coffee }) => {
      if (disposed) return;
      surface = coffee(canvas, heading, context, (ready) => {
        interactive = ready;
        loading = false;
        if (!ready) pointers.clear();
      });
    }).catch((error) => {
      loading = false;
      console.error("Coffee scene unavailable", error);
    });

    return () => {
      disposed = true;
      surface?.dispose();
    };
  });

  const pointers = new Map<number, { x: number; y: number }>();

  function stir(event: PointerEvent) {
    if (!(event.buttons & 1)) return;
    // Measure against the full page: when pinch zoomed, the canvas covers
    // only the visible part of it.
    const page = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const x = (event.clientX - page.left) / page.width;
    const y = 1 - (event.clientY - page.top) / page.height;
    const previous = pointers.get(event.pointerId);
    if (event.type === "pointerdown") {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      if (surface?.stir(x, y, 2.5)) hinted = true;
    } else if (previous) {
      const dx = x - previous.x, dy = y - previous.y;
      if (surface?.stir(x, y, Math.hypot(dx, dy) * 12, dx, dy)) hinted = true;
    } else return;
    pointers.set(event.pointerId, { x, y });
  }
</script>

<main>
  <h1 bind:this={heading} class:loading><span>Paveun</span></h1>
  <canvas bind:this={canvas} class:ready={interactive} aria-hidden="true"></canvas>
  {#if interactive}
    <button
      class:stirred={hinted}
      aria-label="Stir the coffee"
      onpointerdown={stir}
      onpointermove={stir}
      onlostpointercapture={(event) => pointers.delete(event.pointerId)}
      onclick={(event) => {
        if (event.detail === 0) {
          hinted = true;
          surface?.stir(0.5, 0.5, 2.5);
        }
      }}
    >
      <span class:hidden={hinted}>
        <svg aria-hidden="true" width="48" height="18" fill="none" stroke="currentColor">
          <circle cx="24" cy="9" r="1" fill="currentColor" />
          <ellipse cx="24" cy="9" rx="13" ry="4" />
          <ellipse cx="24" cy="9" rx="22" ry="7" opacity=".6" />
        </svg>
        Click to stir
      </span>
    </button>
  {/if}
</main>
