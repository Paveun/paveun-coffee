<script lang="ts">
  import { onMount } from "svelte";
  import { coffee } from "./coffee";

  let canvas: HTMLCanvasElement;
  let surface: ReturnType<typeof coffee>;
  let hinted = $state(false);
  let interactive = $state(false);

  onMount(() => {
    surface = coffee(canvas);
    interactive = !!surface;
    return () => surface?.dispose();
  });

  function stir(event: PointerEvent) {
    if (!(event.buttons & 1)) return;
    hinted = true;
    surface?.stir(event.clientX / canvas.clientWidth, 1 - event.clientY / canvas.clientHeight,
      event.type === "pointerdown" ? 2.5 : 0.24);
  }
</script>

<main>
  <canvas bind:this={canvas} aria-hidden="true"></canvas>
  <h1>Paveun</h1>
  {#if interactive}
    <button
      aria-label="Stir the coffee"
      onpointerdown={stir}
      onpointermove={stir}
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
