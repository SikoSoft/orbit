import { css, html, LitElement, nothing, TemplateResult } from 'lit';
import { customElement, property } from 'lit/decorators.js';

import {
  PublicListNameProp,
  PublicListNameProps,
  publicListNameProps,
} from './public-list-name.models';

@customElement('public-list-name')
export class PublicListName extends LitElement {
  static styles = css`
    :host {
      display: block;
    }

    .name {
      margin: 0;
      padding: 1rem;
      font-size: 2rem;
      font-weight: normal;
      text-align: center;
    }
  `;

  @property({ type: String })
  [PublicListNameProp.NAME]: PublicListNameProps[PublicListNameProp.NAME] =
    publicListNameProps[PublicListNameProp.NAME].default;

  render(): TemplateResult | typeof nothing {
    if (!this[PublicListNameProp.NAME]) {
      return nothing;
    }

    return html`<h1 class="name">${this[PublicListNameProp.NAME]}</h1>`;
  }
}
