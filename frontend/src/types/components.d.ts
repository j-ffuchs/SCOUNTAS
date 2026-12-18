declare module 'components/TagSearchPanel' {
  import { type ForwardRefExoticComponent, type RefAttributes } from 'react'
  import { type TagSearchPanelHandle, type TagSearchPanelProps } from 'shared/components/TagSearchPanel/types'

  export const TagSearchPanel: ForwardRefExoticComponent<
    TagSearchPanelProps & RefAttributes<TagSearchPanelHandle>
  >
}
