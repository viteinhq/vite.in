<script lang="ts">
  /** What chats show for a link. Everybody in the chat sees it. */
  interface Props {
    preview: { title: string; description: string; url: string; image: string };
    /**
     * Where the preview itself leads to. The address of the open invitation, so an invitation for a
     * household leaves it out.
     */
    address?: boolean;
  }
  let { preview, address = true }: Props = $props();
</script>

<svelte:head>
  <meta property="og:title" content={preview.title} />
  <meta property="og:description" content={preview.description} />
  {#if address}<meta property="og:url" content={preview.url} />{/if}
  <meta property="og:image" content={preview.image} />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
</svelte:head>
