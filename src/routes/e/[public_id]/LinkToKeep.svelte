<script lang="ts">
  /** A full address to copy, with what the reader has to know about it. */
  interface Props {
    title: string;
    text: string;
    address: string;
  }
  let { title, text, address }: Props = $props();
</script>

<section>
  <h2>{title}</h2>
  <p>{text}</p>
  <!-- The browser itself opens the address, no script of the app asks for it. -->
  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
  <a class="standalone" href={address} data-sveltekit-reload>{address}</a>
</section>

<style>
  section {
    display: grid;
    gap: var(--space-1);
  }
</style>
