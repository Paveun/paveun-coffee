<script lang="ts">
  import { onMount } from "svelte";
  import type { coffee } from "./coffee";

  let heading: HTMLHeadingElement;
  let canvas: HTMLCanvasElement;
  let surface: ReturnType<typeof coffee>;
  let hinted = $state(false);
  let loading = $state(false);
  let interactive = $state(false);
  let overCoffee = $state(false);
  let stirring = $state(false);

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
        if (!ready) {
          pointers.clear();
          stirring = false;
        }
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
    // Measure against the full page: when pinch zoomed, the canvas covers
    // only the visible part of it.
    const page = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const x = (event.clientX - page.left) / page.width;
    const y = 1 - (event.clientY - page.top) / page.height;
    const horizon = surface?.horizon ?? .57;
    if (event.pointerType === "mouse") {
      overCoffee = y < horizon - .005;
    }
    if (!(event.buttons & 1)) return;
    const previous = pointers.get(event.pointerId);
    if (event.type === "pointerdown") {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      if (surface?.stir(x, y, 2.5)) {
        hinted = true;
        stirring = true;
      }
    } else if (previous) {
      const dx = x - previous.x, dy = y - previous.y;
      if (surface?.stir(x, y, Math.hypot(dx, dy) * 12, dx, dy)) {
        hinted = true;
        stirring = true;
      }
    } else return;
    pointers.set(event.pointerId, { x, y });
  }

  function release(event: PointerEvent) {
    pointers.delete(event.pointerId);
    if (pointers.size === 0) stirring = false;
  }

  function leave() {
    overCoffee = false;
  }
</script>

<main>
  <h1 bind:this={heading} class:loading><span>Paveun</span></h1>
  <canvas bind:this={canvas} class:ready={interactive} aria-hidden="true"></canvas>
  {#if interactive}
    <button
      class:stirred={hinted}
      class:over={overCoffee}
      class:stirring
      aria-label="Stir the coffee"
      onpointerdown={stir}
      onpointermove={stir}
      onpointerleave={leave}
      onlostpointercapture={release}
      onclick={(event) => {
        if (event.detail === 0) {
          hinted = true;
          surface?.stir(0.5, 0.28, 2.5);
        }
      }}
    >
      <span class:hidden={hinted}>
        <svg aria-hidden="true" width="56" height="16" fill="none" stroke="currentColor" stroke-width=".9">
          <circle cx="28" cy="8" r="1.1" fill="currentColor" stroke="none" />
          <ellipse cx="28" cy="8" rx="15" ry="3.5" />
          <ellipse cx="28" cy="8" rx="26" ry="6" opacity=".55" />
        </svg>
        Click to stir
      </span>
    </button>
  {/if}
</main>
