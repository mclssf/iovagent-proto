import type { InjectionKey, Ref } from 'vue';

export const changeVisibilityKey: InjectionKey<Ref<boolean>> = Symbol('prototypeChangeVisibility');
