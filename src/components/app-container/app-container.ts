import { css, html, TemplateResult } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { MobxLitElement } from '@adobe/lit-mobx';

import { PageView, defaultPageView } from '@/models/Page';
import { storage } from '@/lib/Storage';
import { offlineCacheStorage } from '@/lib/OfflineCacheStorage';
import { appState } from '@/state';
import { ViewElement } from '@/lib/ViewElement';
import { api } from '@/lib/Api';
import { navigate, routerState, setupRouter } from '@/lib/Router';
import { themed } from '@/lib/Theme';
import { Router } from '@/models/Router';
import { routes } from '@/routes';

import { OperationPerformedEvent } from '@/components/bulk-manager/bulk-manager.events';
import { ListConfigChangedEvent } from '@/components/list-config/list-config.events';
import { CollapsableToggledEvent } from '@ss/ui/components/ss-collapsable.events';
import { TabIndexChangedEvent } from '@ss/ui/components/tab-container.events';
import { UserLoggedOutEvent } from '@/events/user-logged-out';
import {
  NetworkApiRequestFailedEvent,
  networkApiRequestFailedEventName,
} from '@/events/network-api-request-failed';
import { networkApiRequestSucceededEventName } from '@/events/network-api-request-succeeded';
import { onlineModeToggledEventName } from '@/events/online-mode-toggled';
import { AppReadyEvent } from '@/components/app-container/app-container.events';
import { translate } from '@/lib/Localization';

import '@/components/svg-icon/svg/svg-spinner';
import '@/components/workspace-selector/workspace-selector';
import { Introspection } from 'api-spec/models/Introspection';
import { SettingName } from 'api-spec/models/Setting';
import { ThemeName } from '@/models/Page';
import { StorageSource } from '@/models/Storage';
import { AssistEntityAddedEvent } from '../add-entity-widget/add-entity-widget.events';
import {
  registerServiceWorker,
  getSubscription,
} from '@/lib/push-subscription';
import {
  WorkspaceChangedEvent,
  workspaceChangedEventName,
} from '@/events/workspace-changed';
import { addToast } from '@/lib/Util';
import { NotificationType } from '@ss/ui/components/notification-provider.models';
import { CURATED_COLORS } from '@/components/color-selector/color-selector.models';

export interface ViewChangedEvent extends CustomEvent {
  detail: PageView;
}

@themed()
@customElement('app-container')
export class AppContainer extends MobxLitElement {
  static styles = css`
    .app-container {
      padding-top: 36px;
    }

    .loading {
      display: flex;
      justify-content: center;
      align-items: center;
      padding: 4rem 0;
    }

    svg-spinner {
      width: 36px;
      height: 36px;
      color: var(--text-color, #333);
    }
  `;
  public state = appState;
  private appRouter?: Router;
  private routerView: HTMLDivElement | null = null;
  private initialRestore: Promise<void> = Promise.resolve();

  @state() view: PageView = defaultPageView;
  @state() ready: boolean = false;

  @state()
  get viewComponent(): ViewElement | null {
    if (!this.routerView) {
      return null;
    }
    return this.routerView.querySelector<ViewElement>('*');
  }

  constructor() {
    super();

    this.routerView = document.createElement('div');
  }

  connectedCallback(): void {
    super.connectedCallback();

    this.setAuthToken(storage.getAuthToken());

    window.addEventListener('online', this.handleOnline);
    window.addEventListener('offline', this.handleOffline);
    window.addEventListener(
      'offline-sync-complete',
      this.handleOfflineSyncComplete,
    );
    window.addEventListener(
      networkApiRequestFailedEventName,
      this.handleNetworkApiRequestFailed as EventListener,
    );
    window.addEventListener(
      networkApiRequestSucceededEventName,
      this.handleNetworkApiRequestSucceeded,
    );
    window.addEventListener(
      workspaceChangedEventName,
      this.handleWorkspaceChanged as EventListener,
    );
    window.addEventListener(
      onlineModeToggledEventName,
      this.handleOnlineModeToggled,
    );

    this.addEventListener('view-changed', (e: Event) => {
      this.handleViewChanged(e);
    });

    let saveScrollPosition = false;

    let scrollSaveTimer: ReturnType<typeof setTimeout> | undefined;
    window.addEventListener('scroll', () => {
      if (saveScrollPosition) {
        clearTimeout(scrollSaveTimer);
        scrollSaveTimer = setTimeout(() => {
          storage.setWindowScrollPosition(window.scrollX, window.scrollY);
        }, 100);
      }
    });

    window.addEventListener('view-init', () => {
      saveScrollPosition = false;
    });

    window.addEventListener('view-ready', () => {
      this.state.setViewReady(true);
      const { x, y } = routerState.isPopState
        ? storage.getWindowScrollPosition()
        : { x: 0, y: 0 };
      setTimeout(() => {
        window.scrollTo(x, y);
        setTimeout(() => {
          saveScrollPosition = true;
        }, 10);
      }, 100);
    });

    if (this.state.quickLoad) {
      console.log('[orbit] quick load: booting in offline mode from cache');
      this.state.setOnline(false);
      void offlineCacheStorage.setForcedOffline(true);
    }

    this.initialRestore = this.restoreState();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener('online', this.handleOnline);
    window.removeEventListener('offline', this.handleOffline);
    window.removeEventListener(
      'offline-sync-complete',
      this.handleOfflineSyncComplete,
    );
    window.removeEventListener(
      networkApiRequestFailedEventName,
      this.handleNetworkApiRequestFailed as EventListener,
    );
    window.removeEventListener(
      networkApiRequestSucceededEventName,
      this.handleNetworkApiRequestSucceeded,
    );
    window.removeEventListener(
      workspaceChangedEventName,
      this.handleWorkspaceChanged as EventListener,
    );
    window.removeEventListener(
      onlineModeToggledEventName,
      this.handleOnlineModeToggled,
    );
  }

  private handleOnline = (): void => {
    this.state.setOnline(true);
  };

  private handleOfflineSyncComplete = (): void => {
    void this.restoreState().then(() => {
      this.viewComponent?.sync(true);
    });
  };

  private handleOffline = (): void => {
    this.state.setOnline(false);
  };

  private handleOnlineModeToggled = (): void => {
    this.state.setOnline(!this.state.online);
  };

  private handleWorkspaceChanged = (e: WorkspaceChangedEvent): void => {
    this.state.setActiveWorkspaceId(e.detail.workspaceId);
    this.state.setWorkspaceSelectorVisible(false);

    const filtered = this.state.filteredListConfigs;
    const currentInWorkspace = filtered.some(
      c => c.id === this.state.listConfigId,
    );
    if (!currentInWorkspace) {
      const newId = filtered.length ? filtered[0].id : '';
      this.state.setListConfigId(newId);
      storage.saveActiveListConfigId(newId);
    }
  };

  private handleNetworkApiRequestFailed = (e: Event): void => {
    const event = e as NetworkApiRequestFailedEvent;
    if (event.detail.type === 'offline' || event.detail.type === 'network') {
      console.warn('Network API request failed, setting app state to offline');
      this.state.setOnline(false);
    }
  };

  private handleNetworkApiRequestSucceeded = (): void => {
    if (!this.state.online) {
      this.state.setOnline(true);
    }

    if (offlineCacheStorage.isForcedOffline) {
      void this.exitQuickLoadOffline();
    }
  };

  private async exitQuickLoadOffline(): Promise<void> {
    console.log('[orbit] quick load: network reachable, switching to online');
    await offlineCacheStorage.setForcedOffline(false);
    await this.initialRestore;
    await this.restoreState(true);

    if (!this.viewComponent) {
      return;
    }

    this.viewComponent.sync(true);
  }

  setAuthToken(authToken: string): void {
    api.setAuthToken(authToken);
    this.state.setAuthToken(authToken);
  }

  protected updated(changedProperties: Map<string | symbol, unknown>): void {
    if (changedProperties.has('ready') && this.ready) {
      console.log('[orbit] app-container: ready, dispatching app-ready');
      this.dispatchEvent(new AppReadyEvent({}));
    }
  }

  private async restoreState(silent: boolean = false): Promise<void> {
    console.time('[orbit] restoreState');
    if (!silent) {
      this.ready = false;
    }
    // While quick load holds the app offline, skip network-only fetches so the
    // first render only depends on the local cache. They are fetched once the
    // app switches back online.
    const cacheOnly = offlineCacheStorage.isForcedOffline;
    try {
      this.state.setAssistEnabled(import.meta.env.APP_ENABLE_ASSIST === '1');

      const storageSource = storage.getStorageSource();
      if (storageSource) {
        this.state.setStorageSource(storageSource);
      }

      console.log(
        '[orbit] restoreState: storageSource=%s authToken=%s',
        storageSource,
        !!this.state.authToken,
      );

      if (
        this.state.storageSource === StorageSource.DEVICE ||
        this.state.authToken
      ) {
        console.time('[orbit] restoreState:fetchConfigs');
        let workspacesFetchFailed = false;
        const [listConfigs, entityConfigs, settings, workspaces] =
          await Promise.all([
            storage.getListConfigs(),
            storage.getEntityConfigs(),
            cacheOnly ? null : storage.getSettings().catch(() => null),
            // Workspaces are network-only; keep what's in state until online.
            cacheOnly
              ? this.state.workspaces
              : storage.getWorkspaces().catch(() => {
                  workspacesFetchFailed = true;
                  return [] as typeof this.state.workspaces;
                }),
          ]);
        console.timeEnd('[orbit] restoreState:fetchConfigs');
        console.log(
          '[orbit] restoreState: got %d listConfigs, %d entityConfigs, %d workspaces',
          listConfigs.length,
          entityConfigs.length,
          workspaces.length,
        );

        this.state.setListConfigs(listConfigs);
        this.state.setEntityConfigs(entityConfigs);

        if (settings) {
          this.state.setUserSettings(settings.user);
          this.state.setSystemSettings(settings.system);
        }

        if (workspacesFetchFailed) {
          addToast(
            translate('failedToLoadWorkspaces'),
            NotificationType.ERROR,
          );
        } else if (workspaces.length === 0 && !cacheOnly) {
          const defaultResult = await storage.createWorkspace(
            translate('workspace'),
            listConfigs.map(c => c.id),
            CURATED_COLORS[0],
            false,
            ThemeName.LIGHT,
          );
          if (defaultResult.isOk) {
            this.state.setWorkspaces([defaultResult.value]);
            addToast(
              translate('workspaceCreatedAutomatically'),
              NotificationType.SUCCESS,
            );
          }
        } else {
          this.state.setWorkspaces(workspaces);
        }

        const activeWorkspaceId = storage.getActiveWorkspaceId();
        if (activeWorkspaceId) {
          this.state.setActiveWorkspaceId(activeWorkspaceId);
          const activeWorkspace = this.state.workspaces.find(
            w => w.id === activeWorkspaceId,
          );
          if (activeWorkspace?.color) {
            storage.setActiveWorkspaceColor(activeWorkspace.color);
          }
          if (activeWorkspace?.theme) {
            storage.setActiveWorkspaceTheme(activeWorkspace.theme as ThemeName);
          }
        } else if (this.state.workspaces.length > 0) {
          this.state.setWorkspaceSelectorVisible(true);
        }

        const listConfigId = storage.getActiveListConfigId();
        console.log(
          '[orbit] app-container: stored active list=%s fetched lists=%o',
          listConfigId,
          listConfigs.map(c => ({ id: c.id, name: c.name })),
        );
        this.state.setListConfigId(listConfigId);

        const savedFilter = storage.getActiveFilter();
        if (savedFilter) {
          this.state.setEverythingFilter(savedFilter);
        }
      }

      if (
        !this.state.listConfigId &&
        !storage.hasActiveListConfigId() &&
        this.state.listConfigs.length
      ) {
        const defaultListConfigId = this.state.getSetting<string>(
          SettingName.DEFAULT_LIST_CONFIG,
        );
        const defaultConfig =
          defaultListConfigId &&
          this.state.listConfigs.find(c => c.id === defaultListConfigId);
        this.state.setListConfigId(
          defaultConfig ? defaultConfig.id : this.state.listConfigs[0].id,
        );
      }

      this.state.setListContextMode(storage.getListContextMode());
      this.state.setListContext(storage.getListContext());

      this.state.setTheme(storage.getTheme());

      const view = storage.getSavedView();

      if (view) {
        this.view = view;
      }

      if (this.state.notificationsSupported) {
        try {
          const reg = await registerServiceWorker();
          this.state.setSwRegistration(reg);
          const sub = await getSubscription(reg);
          this.state.setSubscription(sub);
          this.state.setPermissionState(Notification.permission);
        } catch (err) {
          console.warn('[orbit] push notification init failed:', err);
        }
      }
    } catch (error) {
      console.error('[orbit] restoreState: error', error);
    } finally {
      this.ready = true;
      console.timeEnd('[orbit] restoreState');
    }
  }

  private handleViewChanged(e: Event): void {
    const event = e as CustomEvent;
    this.view = event.detail;
    storage.saveView(this.view);
  }

  private handleOperationPerformed(_e: OperationPerformedEvent): void {
    if (!this.viewComponent) {
      return;
    }

    this.viewComponent.sync(false);
  }

  private handleListConfigChanged(_e: ListConfigChangedEvent): void {
    if (!this.viewComponent) {
      return;
    }

    this.viewComponent.sync(true);
  }

  private handleAssistEntityAdded(_e: AssistEntityAddedEvent): void {
    if (!this.viewComponent) {
      return;
    }

    this.viewComponent.sync(true);
  }

  private async handleUserLoggedIn(): Promise<void> {
    this.state.setWidgetIsOpen(false);
    await this.restoreState();
    this.syncUserData();
    navigate('/');
  }

  private async syncUserData(): Promise<void> {
    const introspectionResult = await api.get<{ introspection: Introspection }>(
      'user/introspect',
    );

    if (
      introspectionResult &&
      introspectionResult.isOk &&
      introspectionResult.response.introspection.isLoggedIn
    ) {
      const user = introspectionResult.response.introspection.user;
      this.state.setUser(user);
    }
  }

  private handleCollapsableToggled(e: CollapsableToggledEvent): void {
    const { isOpen, panelId } = e.detail;
    this.state.setCollapsablePanelState(panelId, isOpen);
  }

  private handleTabChanged(e: TabIndexChangedEvent): void {
    const { index, paneId } = e.detail;
    this.state.setTabPaneState(paneId, index);
  }

  private async handleStorageSourceUpdated(): Promise<void> {
    storage.resetDelegatedData();
    await this.restoreState();

    if (this.viewComponent) {
      this.viewComponent.sync(true);
    }
  }

  protected firstUpdated(): void {
    if (!this.routerView) {
      return;
    }

    this.appRouter = setupRouter(
      this.routerView,
      routes,
      import.meta.env.BASE_URL || '/',
    );

    if (!this.state.user && this.state.authToken) {
      this.syncUserData();
    }
  }

  private handleUserLoggedOut = (): void => {
    storage.clear();
  };

  clearSession = (): void => {
    this.dispatchEvent(new UserLoggedOutEvent({}));
    this.setAuthToken('');
    storage.setAuthToken('');
  };

  render(): TemplateResult {
    return html`
      <workspace-selector
        ?forceOpen=${this.state.workspaceSelectorVisible}
      ></workspace-selector>

      <div
        class="app-container"
        @tab-index-changed=${this.handleTabChanged}
        @collapsable-toggled=${this.handleCollapsableToggled}
        @list-config-changed=${this.handleListConfigChanged}
        @operation-performed=${this.handleOperationPerformed}
        @user-logged-in=${this.handleUserLoggedIn}
        @user-logged-out=${this.handleUserLoggedOut}
        @invalid-session=${this.clearSession}
        @storage-source-updated=${this.handleStorageSourceUpdated}
        @assist-entity-added=${this.handleOperationPerformed}
      >
        ${this.ready
          ? this.routerView
          : html`<div class="loading" aria-label=${translate('initializing')}>
              <svg-spinner></svg-spinner>
            </div>`}
      </div>
    `;
  }
}
