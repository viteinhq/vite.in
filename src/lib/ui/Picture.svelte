<script lang="ts">
  import type { Picture } from '#lib/picture.ts';

  /**
   * The picture of an invitation in the place that its template has for it. The place always has the
   * same proportions, so nothing moves when the picture arrives.
   */
  interface Props {
    picture: Picture;
  }
  let { picture }: Props = $props();
</script>

<!-- As wide as the column. The size of the file does not matter, `tokens.css` has the proportions. -->
<div class="picture">
  <img
    class={picture.focus}
    src={picture.src}
    srcset={picture.srcset}
    sizes="(min-width: 42rem) 40rem, 100vw"
    alt={picture.alt ?? ''}
    decoding="async"
  />
</div>

<style>
  .picture {
    inline-size: 100%;
    max-inline-size: var(--invite-picture-width);
    /* Room for a title that hangs over, and for the corners of a picture that is turned. */
    margin-block: var(--invite-picture-space);
    padding: var(--invite-picture-mat);
    border: var(--invite-picture-line) solid var(--invite-picture-edge);
    border-radius: var(--invite-picture-radius);
    background: var(--invite-picture-paper);
    rotate: var(--invite-picture-turn);
  }

  img {
    display: block;
    inline-size: 100%;
    block-size: auto;
    aspect-ratio: var(--invite-picture-ratio);
    border-radius: var(--invite-picture-radius-inside);
    object-fit: cover;
    /* The text that stands for a picture that is missing. */
    font-size: var(--text-sm);
  }

  .top {
    object-position: center top;
  }

  .center {
    object-position: center;
  }

  .bottom {
    object-position: center bottom;
  }
</style>
