<script lang="ts">
  import { onMount } from "svelte";
  import { coffee } from "./coffee";

  let heading: HTMLHeadingElement;
  let canvas: HTMLCanvasElement;
  let surface: ReturnType<typeof coffee>;
  let hinted = $state(false);
  let interactive = $state(false);

  onMount(() => {
    surface = coffee(canvas, heading);
    interactive = !!surface;
    return () => surface?.dispose();
  });

  const pointers = new Map<number, { x: number; y: number }>();

  function stir(event: PointerEvent) {
    if (!(event.buttons & 1)) return;
    const x = event.clientX / canvas.clientWidth;
    const y = 1 - event.clientY / canvas.clientHeight;
    const previous = pointers.get(event.pointerId);
    if (event.type === "pointerdown") {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      hinted = true;
      surface?.stir(x, y, 2.5);
    } else if (previous) {
      const dx = x - previous.x, dy = y - previous.y;
      surface?.stir(x, y, Math.hypot(dx, dy) * 12, dx, dy);
    } else return;
    pointers.set(event.pointerId, { x, y });
  }
</script>

<main>
  <canvas bind:this={canvas} aria-hidden="true"></canvas>
  <h1 bind:this={heading} class:rendered={interactive}>Paveun</h1>
  {#if interactive}
    <button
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
      <span class:hidden={hinted}>Click to stir</span>
    </button>
  {/if}
</main>
