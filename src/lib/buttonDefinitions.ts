import type { PageId } from './pageViews';

// Page eligibility and event properties from the Web page and shared button catalogs.
type Definition = {
  name: string;
  pages: readonly PageId[];
  params?: string;
  common?: true;
};

const authEntryPages = ['register_page', 'login_page'] as const;
const registrationPages = ['register_page'] as const;
const loginPages = ['login_page'] as const;
const verificationPages = ['verification_code_page'] as const;
const confirmationWithBackPages = [
  'verification_code_page',
  'accept_invite_page',
  'account_deletion_confirm_page',
] as const;
const welcomePages = ['namespace_welcome_page'] as const;
const oauthPages = ['oauth_authorize_page'] as const;
const wechatOaCompletePages = ['wechat_oa_complete_page'] as const;
const homeRedirectPages = [
  'wechat_miniprogram_auth_page',
  'not_found_page',
  'route_error_page',
] as const;
const officialAccountPages = ['wechat_official_account_login_page'] as const;
const invitationPages = ['invite_confirm_page'] as const;
const inviteLinkPages = ['workspace_invitation_page'] as const;
const sharePasswordPages = ['share_password_page'] as const;
const shareHeaderPages = [
  'shared_resource_detail_page',
  'resource_not_found_page',
] as const;
const resourceViewsPages = [
  'shared_resource_detail_page',
  'resource_detail_page',
  'resource_edit_page',
] as const;
const resourceWorkspacePages = [
  'shared_resource_detail_page',
  'resource_detail_page',
  'resource_edit_page',
  'workspace_home_page',
  'resource_not_found_page',
  'resource_access_denied_page',
] as const;
const sharedResourcePages = ['shared_resource_detail_page'] as const;
const resourceDetailsPages = [
  'shared_resource_detail_page',
  'resource_detail_page',
] as const;
const chatHomePages = ['chat_home_page'] as const;
const copilotEntryPages = [
  'chat_home_page',
  'resource_detail_page',
  'resource_edit_page',
] as const;
const workspaceChatPages = ['chat_home_page', 'chat_detail_page'] as const;
const chatWithHistoryPages = ['chat_history_page', 'chat_detail_page'] as const;
const chatHistoryPages = ['chat_history_page'] as const;
const chatDetailPages = ['chat_detail_page'] as const;
const chatComposerPages = [
  'chat_home_page',
  'chat_detail_page',
  'shared_chat_home_page',
  'shared_chat_detail_page',
] as const;
const conversationDetailPages = [
  'chat_detail_page',
  'shared_chat_detail_page',
] as const;
const referralPages = ['invite_referral_page'] as const;
const resourceDetailPages = ['resource_detail_page'] as const;
const resourceEditorPages = [
  'resource_detail_page',
  'resource_edit_page',
] as const;
const resourceEditPages = ['resource_edit_page'] as const;
const writableResourcePages = [
  'resource_detail_page',
  'resource_edit_page',
] as const;
const workspaceHomePages = ['workspace_home_page'] as const;
const missingResourcePages = ['resource_not_found_page'] as const;
const deniedResourcePages = ['resource_access_denied_page'] as const;
const authAgreementsPages = [
  'register_page',
  'login_page',
  'verification_code_page',
  'accept_invite_page',
] as const;
const workspaceSidebarPages = [
  'resource_access_denied_page',
  'chat_home_page',
  'chat_history_page',
  'chat_detail_page',
  'workspace_home_page',
  'resource_detail_page',
  'resource_edit_page',
  'invite_referral_page',
  'resource_not_found_page',
] as const;
const shareSidebarPages = [
  'shared_resource_detail_page',
  'shared_chat_home_page',
  'shared_chat_detail_page',
  'resource_not_found_page',
] as const;
const authHeaderPages = [
  'login_page',
  'register_page',
  'verification_code_page',
  'oauth_authorize_page',
  'wechat_auth_callback_page',
  'google_auth_callback_page',
  'wechat_miniprogram_auth_page',
  'wechat_official_account_login_page',
  'account_deletion_confirm_page',
  'invite_confirm_page',
  'workspace_invitation_page',
  'accept_invite_page',
] as const;

export const buttonDefinitions: Record<string, Definition> = {
  wechat_oa_complete_page_retry: { name: '重试', pages: wechatOaCompletePages },
  wechat_oa_complete_page_bind_current: {
    name: '绑定当前账号',
    pages: wechatOaCompletePages,
  },
  wechat_oa_complete_page_switch_account: {
    name: '切换账号',
    pages: wechatOaCompletePages,
  },
  app_download: { name: '下载小黑 App', pages: authEntryPages },
  agreement_toggle: {
    name: '勾选或取消同意协议',
    pages: authEntryPages,
    params: 'agreed',
  },
  email: { name: '使用邮箱注册', pages: registrationPages },
  phone: { name: '使用手机号注册', pages: registrationPages },
  wechat: { name: '使用微信注册', pages: registrationPages },
  google: { name: '使用 Google 注册', pages: registrationPages },
  apple: { name: '使用 Apple 注册', pages: registrationPages },
  invite_code: { name: '填写邀请码', pages: authEntryPages },
  country_select: { name: '选择国家或地区', pages: authEntryPages },
  email_suggestion: { name: '选择邮箱补全项', pages: authEntryPages },
  scan_back: { name: '返回其他登录方式', pages: authEntryPages },
  login_page_email: { name: '使用邮箱登录', pages: loginPages },
  login_page_phone: { name: '使用手机号登录', pages: loginPages },
  login_page_wechat: { name: '使用微信登录', pages: loginPages },
  login_page_google: { name: '使用 Google 登录', pages: loginPages },
  login_page_apple: { name: '使用 Apple 登录', pages: loginPages },
  submit: { name: '注册', pages: registrationPages, params: 'method' },
  login: { name: '去登录', pages: registrationPages },
  otp_mode: { name: '使用验证码登录', pages: loginPages },
  password_mode: { name: '使用密码登录', pages: loginPages },
  send_code: { name: '获取登录验证码', pages: loginPages, params: 'method' },
  login_page_submit: {
    name: '登录',
    pages: loginPages,
    params: 'method',
  },
  register: { name: '去注册', pages: loginPages },
  resend: { name: '重新发送验证码', pages: verificationPages },
  back_to_login: { name: '返回登录页', pages: confirmationWithBackPages },
  create: { name: '创建空间', pages: welcomePages },
  confirm: { name: '确认授权', pages: oauthPages },
  switch_account: { name: '切换账号', pages: oauthPages },
  home: { name: '返回首页', pages: homeRedirectPages },
  pricing: { name: '前往开通页', pages: officialAccountPages },
  invite_confirm_page_login: { name: '前往登录', pages: invitationPages },
  accept: { name: '接受邀请', pages: invitationPages },
  workspace_invitation_page_accept: {
    name: '接受空间邀请',
    pages: inviteLinkPages,
  },
  share_password_page_submit: {
    name: '确认分享密码',
    pages: sharePasswordPages,
  },
  language: { name: '切换语言', pages: shareHeaderPages },
  theme: { name: '切换主题', pages: shareHeaderPages },
  breadcrumb: {
    name: '打开路径项',
    pages: resourceViewsPages,
    params: 'resource_id',
  },
  breadcrumb_more: { name: '展开路径', pages: resourceViewsPages },
  more: { name: '更多操作', pages: resourceWorkspacePages },
  resource_detail_page_more: {
    name: '打开资源操作菜单',
    pages: resourceDetailPages,
  },
  copy_link: { name: '复制分享链接', pages: sharedResourcePages },
  copy_content: { name: '复制正文', pages: resourceViewsPages },
  download_menu: { name: '展开下载格式', pages: resourceDetailsPages },
  download_markdown: { name: '下载 Markdown', pages: resourceDetailsPages },
  wide: { name: '切换宽屏', pages: resourceWorkspacePages },
  local_upload: { name: '本地上传', pages: chatHomePages },
  add_link: { name: '添加链接', pages: copilotEntryPages },
  import_mode: {
    name: '选择链接导入方式',
    pages: chatHomePages,
    params: 'method',
  },
  remove_link: { name: '移除待导入链接', pages: chatHomePages },
  import_cancel: { name: '取消导入', pages: chatHomePages },
  import_save: { name: '保存链接', pages: chatHomePages },
  wechat_assistant: { name: '打开微信助手', pages: chatHomePages },
  extension: { name: '安装浏览器插件', pages: chatHomePages },
  recommendation_next: { name: '切换推荐问题', pages: chatHomePages },
  recommendation_select: { name: '使用推荐问题', pages: chatHomePages },
  history: { name: '打开对话历史', pages: workspaceChatPages },
  new_chat: { name: '新建对话', pages: chatWithHistoryPages },
  search: { name: '搜索对话', pages: chatHistoryPages },
  open_conversation: {
    name: '打开对话',
    pages: chatHistoryPages,
    params: 'chat_id',
  },
  rename: {
    name: '重命名对话',
    pages: chatWithHistoryPages,
    params: 'chat_id',
  },
  delete: { name: '删除对话', pages: chatWithHistoryPages, params: 'chat_id' },
  retry: { name: '重试加载列表', pages: chatHistoryPages },
  chat_detail_page_more: { name: '打开对话菜单', pages: chatDetailPages },
  like: { name: '喜欢', pages: chatDetailPages },
  dislike: { name: '不喜欢', pages: chatDetailPages },
  share: { name: '进入消息分享选择', pages: chatDetailPages },
  share_select: {
    name: '选中分享消息',
    pages: chatDetailPages,
    params: 'message_id',
  },
  share_cancel: { name: '退出分享选择', pages: chatDetailPages },
  share_copy: { name: '复制分享链接', pages: chatDetailPages },
  send: { name: '发送消息', pages: chatComposerPages },
  tool_menu: { name: '打开工具菜单', pages: chatComposerPages },
  tool_toggle: {
    name: '启用或停用工具',
    pages: chatComposerPages,
    params: 'tool',
  },
  context_picker: { name: '选择上下文资源', pages: chatComposerPages },
  remove_context: {
    name: '移除上下文资源',
    pages: chatComposerPages,
    params: 'resource_id',
  },
  chat_mode: { name: '打开对话模式', pages: chatComposerPages },
  chat_mode_select: {
    name: '选择对话模式',
    pages: chatComposerPages,
    params: 'mode',
  },
  approval_mode: { name: '打开审批模式', pages: chatComposerPages },
  approval_select: {
    name: '选择审批模式',
    pages: chatComposerPages,
    params: 'mode',
  },
  thinking_level: { name: '打开思考级别选项', pages: chatComposerPages },
  upload_image: { name: '添加图片', pages: workspaceChatPages },
  remove_image: { name: '移除待发送图片', pages: workspaceChatPages },
  credits: { name: '查看额度详情', pages: workspaceChatPages },
  upgrade: { name: '升级套餐', pages: workspaceChatPages },
  stop: { name: '停止回复', pages: conversationDetailPages },
  message_copy: {
    name: '复制消息',
    pages: conversationDetailPages,
    params: 'message_id',
  },
  message_edit: {
    name: '编辑消息',
    pages: conversationDetailPages,
    params: 'message_id',
  },
  message_save: {
    name: '保存消息编辑',
    pages: conversationDetailPages,
    params: 'message_id',
  },
  message_cancel: {
    name: '取消消息编辑',
    pages: conversationDetailPages,
    params: 'message_id',
  },
  message_retry: {
    name: '重试回复',
    pages: conversationDetailPages,
    params: 'message_id',
  },
  message_previous: {
    name: '上一条消息分支',
    pages: conversationDetailPages,
    params: 'message_id',
  },
  message_next: {
    name: '下一条消息分支',
    pages: conversationDetailPages,
    params: 'message_id',
  },
  reasoning_toggle: {
    name: '展开或折叠思考过程',
    pages: conversationDetailPages,
    params: 'message_id',
  },
  tools_toggle: {
    name: '展开或折叠工具调用',
    pages: conversationDetailPages,
    params: 'message_id',
  },
  image_preview: {
    name: '预览消息图片',
    pages: conversationDetailPages,
    params: 'message_id',
  },
  citation_open: {
    name: '查看引用来源',
    pages: conversationDetailPages,
    params: 'message_id',
  },
  message_index: {
    name: '跳转到消息',
    pages: conversationDetailPages,
    params: 'message_id',
  },
  resource: {
    name: '查看消息引用的资源',
    pages: conversationDetailPages,
    params: 'resource_id',
  },
  decision_select: { name: '选择待确认项', pages: conversationDetailPages },
  chat_detail_page_decision_select: {
    name: '选择审批结果',
    pages: chatDetailPages,
  },
  decision_submit: { name: '提交决策', pages: conversationDetailPages },
  decision_confirm: { name: '确认执行', pages: conversationDetailPages },
  decision_cancel: { name: '取消执行', pages: conversationDetailPages },
  decision_retry: { name: '重试决策', pages: conversationDetailPages },
  details_retry: { name: '重新加载执行详情', pages: chatDetailPages },
  back: { name: '返回', pages: referralPages },
  records: { name: '查看邀请记录', pages: referralPages },
  invite_referral_page_retry: { name: '重新加载', pages: referralPages },
  records_retry: { name: '重新加载邀请记录', pages: referralPages },
  invite: { name: '立即邀请', pages: referralPages },
  task: { name: '执行新人任务', pages: referralPages, params: 'task_code' },
  context_open: {
    name: '打开已选资源',
    pages: chatComposerPages,
    params: 'resource_id',
  },
  pagination: {
    name: '切换历史对话分页',
    pages: chatHistoryPages,
    params: 'page',
  },
  chat_history_page_more: {
    name: '更多对话操作',
    pages: chatHistoryPages,
    params: 'chat_id',
  },
  edit: { name: '编辑资源', pages: resourceDetailPages },
  version_history: { name: '打开版本历史', pages: resourceDetailPages },
  version_select: {
    name: '选择历史版本',
    pages: resourceDetailPages,
    params: 'resource_id',
  },
  version_retry: { name: '重新加载版本列表', pages: resourceDetailPages },
  version_restore: {
    name: '恢复历史版本',
    pages: resourceDetailPages,
    params: 'resource_id',
  },
  version_close: { name: '退出历史版本', pages: resourceDetailPages },
  download_file: { name: '下载原文件', pages: resourceDetailPages },
  download_png: { name: '导出 PNG', pages: resourceDetailPages },
  save: { name: '保存资源', pages: resourceEditPages },
  discard: { name: '放弃编辑', pages: resourceEditPages },
  resource_detail_page_share: {
    name: '打开分享设置',
    pages: resourceDetailPages,
  },
  resource_edit_page_share: { name: '打开分享设置', pages: resourceEditPages },
  resource_detail_page_copy_link: {
    name: '复制资源链接',
    pages: resourceDetailPages,
  },
  resource_edit_page_copy_link: {
    name: '复制资源链接',
    pages: resourceEditPages,
  },
  duplicate: { name: '创建副本', pages: writableResourcePages },
  resource_detail_page_retry: {
    name: '重试加载',
    pages: resourceDetailPages,
  },
  resource_edit_page_retry: { name: '重试资源处理', pages: resourceEditPages },
  move: { name: '移动资源', pages: writableResourcePages },
  trash: { name: '移到回收站', pages: writableResourcePages },
  folder_upload: { name: '上传到文件夹', pages: writableResourcePages },
  copilot: { name: '打开对话面板', pages: writableResourcePages },
  workspace_home_page_copy_link: {
    name: '复制链接',
    pages: workspaceHomePages,
  },
  resource_not_found_page_copy_link: {
    name: '复制链接',
    pages: missingResourcePages,
  },
  resource_access_denied_page_copy_link: {
    name: '复制链接',
    pages: deniedResourcePages,
  },
  resource_detail_page_image_preview: {
    name: '预览正文图片',
    pages: resourceDetailPages,
  },
  shared_resource_detail_page_image_preview: {
    name: '预览正文图片',
    pages: sharedResourcePages,
  },
  image_retry: { name: '重试加载图片', pages: resourceDetailsPages },
  folder_item: {
    name: '打开文件夹子项',
    pages: resourceDetailsPages,
    params: 'resource_id',
  },
  filename_edit: { name: '修改原文件名', pages: resourceDetailPages },
  task_list: { name: '查看资源处理任务', pages: resourceDetailPages },
  task_select: {
    name: '查看具体任务',
    pages: resourceDetailPages,
    params: 'task_type',
  },
  retry_task: { name: '重试处理任务', pages: resourceDetailPages },
  comments_open: { name: '打开评论', pages: resourceViewsPages },
  comments_close: { name: '收起评论', pages: resourceViewsPages },
  comment_create: { name: '添加评论', pages: resourceViewsPages },
  comment_reply: {
    name: '回复评论',
    pages: resourceViewsPages,
    params: 'comment_id',
  },
  comment_submit: { name: '发送评论', pages: resourceViewsPages },
  comment_cancel: { name: '取消评论编辑', pages: resourceViewsPages },
  comment_edit: {
    name: '编辑评论',
    pages: resourceViewsPages,
    params: 'comment_id',
  },
  comment_save: {
    name: '保存评论修改',
    pages: resourceViewsPages,
    params: 'comment_id',
  },
  comment_delete: {
    name: '删除评论',
    pages: resourceViewsPages,
    params: 'comment_id',
  },
  comment_copy: {
    name: '复制评论链接',
    pages: resourceViewsPages,
    params: 'comment_id',
  },
  comment_navigate: {
    name: '定位到评论',
    pages: resourceViewsPages,
    params: 'comment_id',
  },
  comment_image: { name: '预览评论图片', pages: resourceViewsPages },
  comment_image_remove: { name: '移除待发送图片', pages: resourceViewsPages },
  comment_mention: { name: '选择提及成员', pages: resourceViewsPages },
  comment_thread: {
    name: '展开或折叠评论串',
    pages: resourceViewsPages,
    params: 'comment_id',
  },
  recent_resource: {
    name: '打开最近资源',
    pages: chatHomePages,
    params: 'resource_id',
  },
  folder_load_more: {
    name: '加载更多子资源',
    pages: resourceDetailsPages,
    params: 'resource_id',
  },
  code_copy: { name: '复制代码块', pages: resourceViewsPages },
  toc_jump: {
    name: '跳至目录标题',
    pages: resourceViewsPages,
    params: 'heading_level',
  },
  editor_format: {
    name: '选择文本格式',
    pages: resourceEditPages,
    params: 'format',
  },
  editor_block: {
    name: '选择区块类型',
    pages: resourceEditPages,
    params: 'block_type',
  },
  editor_link: { name: '编辑超链接', pages: resourceEditPages },
  editor_image: { name: '插入图片', pages: resourceEditPages },
  editor_mention: { name: '选择提及对象', pages: resourceEditPages },
  editor_comment: { name: '为选区添加评论', pages: resourceEditPages },
  credits_help: { name: '查看积分说明', pages: referralPages },
  resource_close: { name: '关闭当前资源', pages: resourceDetailPages },
  editor_block_copy: { name: '复制区块', pages: resourceEditPages },
  editor_block_duplicate: { name: '创建区块副本', pages: resourceEditPages },
  editor_block_delete: { name: '删除区块', pages: resourceEditPages },
  editor_block_move: {
    name: '移动区块',
    pages: resourceEditPages,
    params: 'direction',
  },
  editor_anchor_copy: { name: '复制区块锚点链接', pages: resourceEditPages },
  editor_color: {
    name: '选择文字颜色',
    pages: resourceEditPages,
    params: 'color',
  },
  editor_highlight: {
    name: '选择高亮颜色',
    pages: resourceEditPages,
    params: 'color',
  },
  editor_align: {
    name: '设置文本对齐',
    pages: resourceEditPages,
    params: 'alignment',
  },
  editor_format_reset: { name: '清除文字格式', pages: resourceEditPages },
  editor_emoji: { name: '选择表情', pages: resourceEditPages },
  editor_image_align: {
    name: '设置图片对齐',
    pages: resourceEditPages,
    params: 'alignment',
  },
  editor_image_caption: { name: '设置图片说明', pages: resourceEditPages },
  editor_image_download: { name: '下载图片', pages: resourceEditPages },
  editor_table_insert: {
    name: '插入表格行或列',
    pages: resourceEditPages,
    params: 'axis',
  },
  editor_table_remove: {
    name: '删除表格行或列',
    pages: resourceEditPages,
    params: 'axis',
  },
  editor_table_duplicate: {
    name: '复制表格行或列',
    pages: resourceEditPages,
    params: 'axis',
  },
  editor_table_move: {
    name: '移动表格行或列',
    pages: resourceEditPages,
    params: 'axis',
  },
  editor_table_sort: {
    name: '表格排序',
    pages: resourceEditPages,
    params: 'direction',
  },
  editor_table_merge_split: {
    name: '合并或拆分单元格',
    pages: resourceEditPages,
    params: 'action',
  },
  editor_table_header: {
    name: '切换表头',
    pages: resourceEditPages,
    params: 'axis',
  },
  editor_table_clear: {
    name: '清空表格行或列',
    pages: resourceEditPages,
    params: 'axis',
  },
  editor_table_width: { name: '调整表格宽度', pages: resourceEditPages },
  decision_navigate: {
    name: '切换决策问题',
    pages: conversationDetailPages,
    params: 'direction',
  },
  scroll_bottom: { name: '跳到对话底部', pages: conversationDetailPages },
  share_select_all: { name: '全选或取消全选消息', pages: chatDetailPages },
  balance_action: {
    name: '处理余额不足提醒',
    pages: chatDetailPages,
    params: 'action',
  },
  balance_close: { name: '关闭余额提醒', pages: chatDetailPages },
  thread_next: {
    name: '查看下一条评论串',
    pages: resourceViewsPages,
    params: 'comment_id',
  },
  thread_previous: {
    name: '查看上一条评论串',
    pages: resourceViewsPages,
    params: 'comment_id',
  },
  thread_resolve: {
    name: '标为已解决',
    pages: resourceViewsPages,
    params: 'comment_id',
  },
  thread_reopen: {
    name: '重新打开评论串',
    pages: resourceViewsPages,
    params: 'comment_id',
  },
  terms: { name: '服务协议（站内）', pages: authAgreementsPages },
  privacy: { name: '隐私政策（站内）', pages: authAgreementsPages },
  message_content: {
    name: '消息正文链接（站内）',
    pages: conversationDetailPages,
  },
  citation_source: { name: '引用来源（站内）', pages: conversationDetailPages },
  rule_reference: { name: '活动说明链接（站内）', pages: referralPages },
  source_url: { name: '资源原文（站内）', pages: resourceDetailsPages },
  content: { name: '正文链接（站内）', pages: resourceDetailsPages },
  sidebar_invite_members_button: {
    name: '侧边栏_邀请空间成员',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_resource_tab: {
    name: '侧边栏_资源标签',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_chat_tab: {
    name: '侧边栏_对话标签',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_resource_item: {
    name: '侧边栏_资源项',
    pages: workspaceSidebarPages,
    params: 'resource_id',
    common: true,
  },
  sidebar_chat_home_button: {
    name: '侧边栏_打开对话首页',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_chat_history_button: {
    name: '侧边栏_打开历史对话',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_chat_item_button: {
    name: '侧边栏_打开对话',
    pages: workspaceSidebarPages,
    params: 'chat_id',
    common: true,
  },
  sidebar_chat_new_button: {
    name: '侧边栏_新建对话',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_chat_search_button: {
    name: '侧边栏_搜索对话',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_chat_refresh_button: {
    name: '侧边栏_刷新对话列表',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_notifications_button: {
    name: '侧边栏_打开通知',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_referral_button: {
    name: '侧边栏_打开邀请有礼',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_community_button: {
    name: '侧边栏_打开社区',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_collapse_button: {
    name: '侧边栏_展开或收起侧边栏',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_docs_button: {
    name: '侧边栏_使用文档',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_download_button: {
    name: '侧边栏_下载 App',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_feedback_button: {
    name: '侧边栏_意见反馈',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_pricing_button: {
    name: '侧边栏_套餐价格',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_workspace_upgrade_button: {
    name: '侧边栏_空间切换菜单升级入口',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_contact_button: {
    name: '侧边栏_联系我们',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_switch_workspace_button: {
    name: '侧边栏_打开空间切换菜单',
    pages: workspaceSidebarPages,
    common: true,
  },
  share_sidebar_collapse_button: {
    name: '分享侧边栏_展开或收起侧边栏',
    pages: shareSidebarPages,
    common: true,
  },
  share_sidebar_chat_button: {
    name: '分享侧边栏_打开分享对话',
    pages: shareSidebarPages,
    common: true,
  },
  share_sidebar_resource_button: {
    name: '分享侧边栏_打开分享资源',
    pages: shareSidebarPages,
    params: 'resource_id',
    common: true,
  },
  share_sidebar_node_toggle_button: {
    name: '分享侧边栏_展开或收起文件夹',
    pages: shareSidebarPages,
    params: 'resource_id',
    common: true,
  },
  share_sidebar_section_toggle_button: {
    name: '分享侧边栏_展开或收起资源分区',
    pages: shareSidebarPages,
    common: true,
  },
  share_sidebar_context_add_button: {
    name: '分享侧边栏_添加资源到对话上下文',
    pages: shareSidebarPages,
    params: 'resource_id',
    common: true,
  },
  sidebar_search_button: {
    name: '侧边栏_搜索资源',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_refresh_resources_button: {
    name: '侧边栏_刷新资源树',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_settings_button: {
    name: '侧边栏_打开设置',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_namespace_create_button: {
    name: '侧边栏_创建空间',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_namespace_select_button: {
    name: '侧边栏_切换到指定空间',
    pages: workspaceSidebarPages,
    params: 'namespace_id',
    common: true,
  },
  sidebar_upgrade_button: {
    name: '侧边栏_升级空间套餐',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_section_toggle_button: {
    name: '侧边栏_展开或收起资源分区',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_section_menu_button: {
    name: '侧边栏_打开资源分区菜单',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_node_toggle_button: {
    name: '侧边栏_展开或收起资源节点',
    pages: workspaceSidebarPages,
    params: 'resource_id',
    common: true,
  },
  sidebar_folder_create_button: {
    name: '侧边栏_新建文件夹',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_file_create_button: {
    name: '侧边栏_新建文档',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_file_upload_button: {
    name: '侧边栏_上传文件',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_resource_rename_button: {
    name: '侧边栏_编辑资源',
    pages: workspaceSidebarPages,
    params: 'resource_id',
    common: true,
  },
  sidebar_resource_delete_button: {
    name: '侧边栏_删除资源',
    pages: workspaceSidebarPages,
    params: 'resource_id',
    common: true,
  },
  sidebar_smart_folder_create_button: {
    name: '侧边栏_创建智能文件夹',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_rss_folder_create_button: {
    name: '侧边栏_创建订阅文件夹',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_feed_create_button: {
    name: '侧边栏_添加订阅源',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_link_open_button: {
    name: '侧边栏_添加链接',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_selection_toggle_button: {
    name: '侧边栏_切换多选模式',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_selection_select_button: {
    name: '侧边栏_选中资源项',
    pages: workspaceSidebarPages,
    params: 'resource_id',
    common: true,
  },
  sidebar_selection_cancel_button: {
    name: '侧边栏_退出多选',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_batch_create_button: {
    name: '侧边栏_批量创建',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_batch_delete_button: {
    name: '侧边栏_批量删除',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_move_open_button: {
    name: '侧边栏_移动所选资源',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_sort_open_button: {
    name: '侧边栏_打开排序菜单',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_sort_select_button: {
    name: '侧边栏_选择排序方式',
    pages: workspaceSidebarPages,
    params: 'sort',
    common: true,
  },
  sidebar_trash_open_button: {
    name: '侧边栏_打开回收站',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_resource_edit_button: {
    name: '侧边栏_进入资源编辑',
    pages: workspaceSidebarPages,
    params: 'resource_id',
    common: true,
  },
  sidebar_locate_source_button: {
    name: '侧边栏_定位原资源',
    pages: workspaceSidebarPages,
    params: 'resource_id',
    common: true,
  },
  sidebar_context_add_button: {
    name: '侧边栏_将资源加入对话',
    pages: workspaceSidebarPages,
    params: 'resource_id',
    common: true,
  },
  sidebar_context_add_all_button: {
    name: '侧边栏_将全部子项加入对话',
    pages: workspaceSidebarPages,
    params: 'resource_id',
    common: true,
  },
  sidebar_batch_context_add_button: {
    name: '侧边栏_将所选项加入对话',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_batch_move_button: {
    name: '侧边栏_批量移动资源',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_settings_invitation_open_button: {
    name: '侧边栏_设置_打开邀请',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_settings_group_select_button: {
    name: '侧边栏_设置_选择成员组',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_settings_invitation_delete_button: {
    name: '侧边栏_设置_删除邀请',
    pages: workspaceSidebarPages,
    common: true,
  },
  sidebar_local_runtime_execution_toggle_button: {
    name: '侧边栏_本地运行_切换执行设置',
    pages: chatDetailPages,
    common: true,
  },
  sidebar_local_runtime_execution_cancel_button: {
    name: '侧边栏_本地运行_取消执行设置',
    pages: chatDetailPages,
    common: true,
  },
  sidebar_local_runtime_execution_confirm_button: {
    name: '侧边栏_本地运行_确认执行设置',
    pages: chatDetailPages,
    common: true,
  },
  sidebar_local_runtime_run_cancel_button: {
    name: '侧边栏_本地运行_取消任务执行',
    pages: chatDetailPages,
    common: true,
  },
  share_sidebar_resource_menu_button: {
    name: '分享侧边栏_打开资源操作菜单',
    pages: shareSidebarPages,
    params: 'resource_id',
    common: true,
  },
  share_sidebar_context_add_all_button: {
    name: '分享侧边栏_将所有子资源加入对话',
    pages: shareSidebarPages,
    params: 'resource_id',
    common: true,
  },
  auth_header_brand_home_button: {
    name: '认证页头_官网首页',
    pages: authHeaderPages,
    common: true,
  },
  auth_header_language_button: {
    name: '认证页头_切换语言',
    pages: authHeaderPages,
    common: true,
  },
  auth_header_theme_button: {
    name: '认证页头_切换主题',
    pages: authHeaderPages,
    common: true,
  },
  copilot_panel_collapse_button: {
    name: '对话面板_收起对话面板',
    pages: workspaceSidebarPages,
    common: true,
  },
  credit_shortage_view_usage_button: {
    name: '积分不足提示_查看用量',
    pages: resourceEditorPages,
    common: true,
  },
  credit_shortage_upgrade_button: {
    name: '积分不足提示_扩容或升级',
    pages: resourceEditorPages,
    common: true,
  },
  copilot_panel_expand_button: {
    name: '对话面板_展开为完整对话',
    pages: workspaceSidebarPages,
    common: true,
  },
};
