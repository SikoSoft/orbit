import { customElement, state } from 'lit/decorators.js';
import { EntityList } from '@/components/entity-list/entity-list';
import { EntityListResult } from '../entity-list/entity-list.models';
import { storage } from '@/lib/Storage';
import { MobxReactionsController } from '@/lib/MobxReactionController';
import { routerState } from '@/lib/Router';
import { ListReadyEvent } from './public-entity-list.events';

@customElement('public-entity-list')
export class PublicEntityList extends EntityList {
  private rx = new MobxReactionsController(this);

  @state()
  params: Record<string, string> = {};

  private listName = '';
  private restoreAppState: (() => void) | null = null;

  constructor() {
    super();

    this.rx.add({
      expr: () => routerState.params,
      effect: newParams => {
        this.params = newParams;
      },
      opts: { fireImmediately: true },
    });
  }

  async connectedCallback(): Promise<void> {
    // Logged out, there is no user state to hand back.
    if (this.state.authToken) {
      this.restoreAppState = this.captureAppState();
    }
    await super.connectedCallback();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.restoreAppState) {
      this.restoreAppState();
    }
  }

  // Viewing a public list borrows the shared app state, so hand it back on exit.
  private captureAppState(): () => void {
    const { listConfigId, listConfigs, entityConfigs } = this.state;
    const { listFilter, listSort, listSetting } = this.state;

    return (): void => {
      console.log('[orbit] public-entity-list: restoring list %s', listConfigId);
      this.state.setListConfigId(listConfigId);
      this.state.setListConfigs(listConfigs);
      this.state.setEntityConfigs(entityConfigs);
      this.state.setListFilter(listFilter);
      this.state.setListSort(listSort);
      this.state.setListSetting(listSetting);
    };
  }

  // The base class reactions outlive the element; don't let them reload it.
  async load(more = false): Promise<void> {
    if (!this.isConnected) {
      return;
    }

    await super.load(more);
  }

  @state()
  get listConfigId(): string {
    return this.params.id;
  }

  async getEntities(): Promise<EntityListResult> {
    try {
      const listResult = await storage.getList(
        this.listConfigId,
        this.start,
        this.perPage,
      );
      if (!this.isConnected) {
        return { entities: [], total: 0 };
      }
      if (listResult.isOk) {
        this.listName = listResult.value.listConfig?.name || '';
        console.log(
          '[orbit] public-entity-list: requested=%s received=%s name=%s',
          this.listConfigId,
          listResult.value.listConfig?.id,
          this.listName,
        );
        this.state.setEntityConfigs(listResult.value.entityConfigs);
        if (
          listResult.value.listConfig?.id &&
          (!this.state.listConfig ||
            this.state.listConfig.id !== listResult.value.listConfig.id)
        ) {
          this.state.addListConfig(listResult.value.listConfig);
          this.state.setListConfigId(this.listConfigId);
        }
        return listResult.value;
      }

      console.warn(
        '[orbit] public-entity-list: getList failed for %s',
        this.listConfigId,
        listResult.error,
      );

      return {
        entities: [],
        total: 0,
      };
    } catch (error) {
      console.error('Error fetching public list:', error);

      return {
        entities: [],
        total: 0,
      };
    } finally {
      this.dispatchEvent(new ListReadyEvent({ name: this.listName }));
    }
  }
}
