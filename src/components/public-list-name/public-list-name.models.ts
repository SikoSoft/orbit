import { ControlType } from 'api-spec/models/Setting';
import { PropConfigMap, PropTypes } from '@/models/Prop';

export enum PublicListNameProp {
  NAME = 'name',
}

export interface PublicListNameProps extends PropTypes {
  [PublicListNameProp.NAME]: string;
}

export const publicListNameProps: PropConfigMap<PublicListNameProps> = {
  [PublicListNameProp.NAME]: {
    default: '',
    description: 'The name of the public list',
    control: { type: ControlType.TEXT },
  },
};
