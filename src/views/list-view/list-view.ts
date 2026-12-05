import { css, html, nothing, TemplateResult } from 'lit';
import { customElement, query, state } from 'lit/decorators.js';

import '@/components/entity-list/entity-list';
import '@/components/entity-list-customizer/entity-list-customizer';
import '@/components/list-config/list-config';
import '@/components/logged-in/logged-in';
import '@/components/public-entity-list/public-entity-list';
import '@/components/public-list-name/public-list-name';
import '@/components/user-header/user-header';
import '@/components/bulk-manager/bulk-manager';

import { appState } from '@/state';
import { storage } from '@/lib/Storage';
import { routerState, navigate } from '@/lib/Router';
import { ViewElement } from '@/lib/ViewElement';
import { EntityList } from '@/components/entity-list/entity-list';
import { PublicEntityList } from '@/components/public-entity-list/public-entity-list';
import {
  listReadEventName,
  ListReadyEvent,
} from '@/components/public-entity-list/public-entity-list.events';
import {
  listConfigChangedEventName,
  ListConfigChangedEvent,
} from '@/components/list-config/list-config.events';
import { performLogout } from '@/lib/Auth';
import { forbiddenApiRequestEventName } from '@/events/forbidden-api-request';
import { UserLoggedOutEvent } from '@/events/user-logged-out';

@customElement('list-view')
export class ListView extends ViewElement {
  static styles = [
    css`
      .view-content {
        margin-top: 1rem;
      }
    `,
  ];

  private appState = appState;

  @state() publicListName = '';
  @state() isPublicList = false;

  @query('entity-list')
  entityList: EntityList | undefined;

  @query('public-entity-list')
  publicEntityList: PublicEntityList | undefined;

  constructor() {
    super();
    this.addEventListener(listReadEventName, (e: Event) => {
      this.publicListName = (e as ListReadyEvent).detail.name;
      console.log('[orbit] list-view: list-ready name=%s', this.publicListName);
    });
    this.addEventListener(listConfigChangedEventName, (e: Event) => {
      const event = e as ListConfigChangedEvent;
      const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
      history.replaceState({}, '', base + '/list/' + event.detail.listConfigId);
    });
  }

  private handleForbiddenRequest = async (): Promise<void> => {
    window.removeEventListener(
      forbiddenApiRequestEventName,
      this.handleForbiddenRequest,
    );
    const success = await performLogout();
    if (success) {
      this.dispatchEvent(new UserLoggedOutEvent({}));
      navigate('/');
    }
  };

  connectedCallback(): void {
    super.connectedCallback();
    // Decided once: loading a public list adds its config to the app state.
    this.isPublicList = this.checkIsPublicList();
    console.log(
      '[orbit] list-view: routeId=%s loggedIn=%s isPublicList=%s activeId=%s knownIds=%o',
      routerState.params['id'],
      this.isLoggedIn(),
      this.isPublicList,
      this.appState.listConfigId,
      this.appState.listConfigs.map(c => c.id),
    );

    // A forbidden list that isn't the user's own must not end their session.
    if (!this.isLoggedIn() || !this.isPublicList) {
      window.addEventListener(
        forbiddenApiRequestEventName,
        this.handleForbiddenRequest,
      );
    }
    if (!this.isPublicList) {
      this.initAuthenticated();
    }
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener(
      forbiddenApiRequestEventName,
      this.handleForbiddenRequest,
    );
  }

  sync(reset: boolean): void {
    if (this.isPublicList) {
      this.publicEntityList?.sync(reset);
    } else {
      this.entityList?.sync(reset);
    }
  }

  private isLoggedIn(): boolean {
    return storage.getAuthToken() !== '';
  }

  private checkIsPublicList(): boolean {
    if (!this.isLoggedIn()) {
      return true;
    }
    const id = routerState.params['id'];
    return !!id && !this.appState.listConfigs.some(c => c.id === id);
  }

  private initAuthenticated(): void {
    const id = routerState.params['id'] || '';

    if (!id) {
      const activeId = this.appState.listConfigId;
      if (activeId) {
        const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
        history.replaceState({}, '', base + '/list/' + activeId);
      }
      return;
    }

    const matchingConfig = this.appState.listConfigs.find(c => c.id === id);
    if (matchingConfig && matchingConfig.id !== this.appState.listConfigId) {
      this.appState.setListConfigId(id);
      storage.saveActiveListConfigId(id);
    }
  }

  render(): TemplateResult {
    if (this.isPublicList) {
      return html`
        ${this.isLoggedIn() ? html`<user-header></user-header>` : nothing}
        <public-list-name name=${this.publicListName}></public-list-name>
        <public-entity-list publicView></public-entity-list>
      `;
    }

    return html`
      <user-header></user-header>
      <bulk-manager></bulk-manager>
      <div class="view-content">
        <logged-in><list-config></list-config></logged-in>
        <entity-list-customizer></entity-list-customizer>
        <entity-list></entity-list>
      </div>
    `;
  }
}
