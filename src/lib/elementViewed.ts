const elements = {
  chat_home_page_local_upload_button: ['对话首页_本地上传', 'button'],
  chat_home_page_add_link_button: ['对话首页_添加链接', 'button'],
  sidebar_file_upload_button: ['侧边栏_上传文件', 'button'],
  sidebar_link_open_button: ['侧边栏_添加链接', 'button'],
  sidebar_file_create_button: ['侧边栏_新建文档', 'button'],
  sidebar_folder_create_button: ['侧边栏_新建文件夹', 'button'],
  sidebar_smart_folder_create_button: ['侧边栏_创建智能文件夹', 'button'],
  sidebar_rss_folder_create_button: ['侧边栏_创建订阅文件夹', 'button'],
  sidebar_batch_create_button: ['侧边栏_批量创建', 'button'],
  resource_menu_duplicate_button: ['资源菜单_创建副本', 'button'],
  resource_menu_folder_upload_button: ['资源菜单_上传到文件夹', 'button'],
  resource_menu_add_link_button: ['资源菜单_添加链接', 'button'],
  conversation_ai_input: ['对话主区_AI 输入框', 'input'],
  copilot_ai_input: ['Copilot 面板_AI 输入框', 'input'],
  paywall: ['付费墙', 'dialog'],
  invite_referral_upload_guide: ['新人上传引导', 'tooltip'],
  referral_task: ['邀请有礼任务', 'button'],
  referral_entry: ['邀请有礼入口', 'entry'],
  answer_feedback_entry: ['AI 回答反馈入口', 'entry'],
  assistant_surface: ['助手管理界面', 'surface'],
  citation_hover_card: ['引用来源悬浮卡', 'hover_card'],
  mention_hover_card: ['提及资源悬浮卡', 'hover_card'],
  message_index_hover_card: ['消息目录悬浮卡', 'hover_card'],
} as const;

export type ElementId = keyof typeof elements;
export const elementViewedName = '元素曝光';

export function elementProperties(element_id: ElementId) {
  const [element_name, element_type] = elements[element_id];
  return { element_id, element_name, element_type };
}
