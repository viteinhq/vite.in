<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import DesignPicture from './DesignPicture.svelte';
  import FieldError from './FieldError.svelte';
  import { designOf, THEMES, VARIANTS, type Theme } from './themes.ts';

  /** The choice of a template and of one of its sets of colours. The two are sent separately. */
  interface Props {
    /** As stored or as sent before. Whatever is not known starts with the first design. */
    theme?: string;
    variant?: string;
    themeError?: string;
    variantError?: string;
    autofocusTheme?: boolean;
    autofocusVariant?: boolean;
  }
  let {
    theme = '',
    variant = '',
    themeError,
    variantError,
    autofocusTheme,
    autofocusVariant
  }: Props = $props();
  const id = $props.id();

  const start = $derived(designOf(theme, Number(variant)));
  let chosenTheme = $derived(start.theme);
  let chosenVariant = $derived(start.variant);

  const NAMES: Record<Theme, () => string> = {
    plakat: m.design_plakat,
    papiergarten: m.design_papiergarten,
    briefkarte: m.design_briefkarte
  };
  const COLORS: Record<Theme, (() => string)[]> = {
    plakat: [m.design_plakat_1, m.design_plakat_2, m.design_plakat_3],
    papiergarten: [m.design_papiergarten_1, m.design_papiergarten_2, m.design_papiergarten_3],
    briefkarte: [m.design_briefkarte_1, m.design_briefkarte_2, m.design_briefkarte_3]
  };
</script>

<!-- See ReplyChoice.svelte for the role. -->
<div class="design">
  <fieldset
    data-field
    role="radiogroup"
    aria-labelledby="{id}-theme"
    aria-invalid={themeError ? true : undefined}
    aria-describedby={themeError ? `${id}-theme-error` : undefined}
    class={{ invalid: themeError }}
  >
    <legend id="{id}-theme">{m.design_theme()}</legend>
    <div class="options">
      {#each THEMES as value, index (value)}
        <label>
          <!-- svelte-ignore a11y_autofocus -->
          <input
            type="radio"
            name="theme"
            {value}
            autofocus={autofocusTheme && index === 0}
            bind:group={chosenTheme}
          />
          <span class="face">
            <span class="picture"><DesignPicture theme={value} /></span>
            <span class="name">{NAMES[value]()}</span>
          </span>
        </label>
      {/each}
    </div>
    <FieldError id="{id}-theme-error" error={themeError} />
  </fieldset>

  <fieldset
    data-field
    role="radiogroup"
    aria-labelledby="{id}-variant"
    aria-invalid={variantError ? true : undefined}
    aria-describedby={variantError ? `${id}-variant-error` : undefined}
    class={{ invalid: variantError }}
  >
    <legend id="{id}-variant">{m.design_variant()}</legend>
    <div class="options">
      {#each VARIANTS as value, index (value)}
        <label>
          <!-- svelte-ignore a11y_autofocus -->
          <input
            type="radio"
            name="theme_variant"
            {value}
            autofocus={autofocusVariant && index === 0}
            bind:group={chosenVariant}
          />
          <span class="face">
            <!-- The style sheet shows the colours of the chosen template, also without scripts. -->
            {#each THEMES as of (of)}
              <span class="of" data-of={of}>
                <span class="swatch" data-theme={of} data-variant={value} aria-hidden="true">
                  <span class="scene"></span><span class="text"></span><span class="form"
                  ></span><span class="accent"></span>
                </span>
                <span class="name">{COLORS[of][index]?.()}</span>
              </span>
            {/each}
          </span>
        </label>
      {/each}
    </div>
    <FieldError id="{id}-variant-error" error={variantError} />
  </fieldset>
</div>

<style>
  .design {
    display: grid;
    gap: var(--space-3);
  }

  legend {
    padding: 0;
    margin-block-end: var(--space-1);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
  }

  .options {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--column-design)), 1fr));
    gap: var(--space-2);
  }

  .options:not(:last-child) {
    margin-block-end: var(--space-2);
  }

  label {
    position: relative;
    display: grid;
    min-inline-size: 0;
  }

  /* The real radio button covers the whole area, so that it receives every click. */
  input {
    position: absolute;
    inset: 0;
    z-index: 1;
    inline-size: 100%;
    block-size: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }

  .face {
    display: grid;
    align-content: start;
    min-inline-size: 0;
    min-block-size: var(--target);
    border: var(--border-strong) solid var(--color-field-border);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    line-height: var(--leading-heading);
    text-align: center;
    transition:
      background-color var(--duration) var(--ease),
      color var(--duration) var(--ease);
  }

  .picture {
    display: block;
    aspect-ratio: var(--picture);
    overflow: hidden;
    border-block-end: var(--border-strong) solid var(--color-field-border);
  }

  .name {
    padding: var(--space-1) 0;
  }

  .of {
    display: grid;
  }

  .swatch {
    display: grid;
    grid-template-columns: 2fr 1fr 2fr 1fr;
    block-size: var(--swatch);
    border-block-end: var(--border) solid var(--color-field-border);
    forced-color-adjust: none;
  }

  .scene {
    background: var(--invite-scene);
  }

  .text {
    background: var(--invite-text);
  }

  .form {
    background: var(--invite-form-bg);
  }

  .accent {
    background: var(--invite-accent);
  }

  /* A number of colours means something else in each template. */
  .design:has([value='plakat']:checked) .of:not([data-of='plakat']),
  .design:has([value='papiergarten']:checked) .of:not([data-of='papiergarten']),
  .design:has([value='briefkarte']:checked) .of:not([data-of='briefkarte']) {
    display: none;
  }

  input:hover + .face {
    text-decoration: underline;
    text-decoration-thickness: var(--border-strong);
    text-underline-offset: var(--underline-offset);
  }

  /* The words turn, and a second line surrounds the choice, so it does not depend on a colour. */
  input:checked + .face {
    border-color: var(--color-selected);
    outline: var(--border-strong) solid var(--color-selected);
    background: var(--color-selected);
    color: var(--color-on-selected);
  }

  /* In the corner of the picture, so that the name keeps the whole width where letters are wider. */
  input:checked + .face::after {
    content: '✓' / '';
    position: absolute;
    inset-block-start: 0;
    inset-inline-start: 0;
    padding-inline: var(--space-1);
    background: var(--color-selected);
  }

  input:focus-visible + .face {
    outline: var(--focus-width) solid var(--color-focus);
    outline-offset: var(--focus-offset);
  }

  .invalid .face {
    border: var(--rule) solid var(--color-danger);
  }
</style>
