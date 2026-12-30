// Event IDs, Chinese labels and property allowlists from the Feishu Web dialog table.
export interface DialogDefinition {
  name: string;
  params: string[];
  buttons: Record<string, [name: string, signals: string[], params: string[]]>;
}

const feedbackFields = [
  'chat_id',
  'message_id',
  'operation_id',
  'exposure_id',
  'previous_state',
  'target_state',
];

export const dialogDefinitions: Record<string, DialogDefinition> = {
  auth_agreement_dialog: {
    name: '同意用户协议弹窗',
    params: [],
    buttons: {
      accept: [
        '同意用户协议弹窗_同意协议',
        ['agreement_accept', 'user_agreement_confirm'],
        [],
      ],
      decline: [
        '同意用户协议弹窗_暂不同意',
        ['agreement_decline', 'user_agreement_cancel'],
        [],
      ],
      terms: ['同意用户协议弹窗_查看服务协议（站内）', [], []],
      privacy: ['同意用户协议弹窗_查看隐私政策（站内）', [], []],
    },
  },
  auth_invite_code_dialog: {
    name: '填写邀请码弹窗',
    params: [],
    buttons: {
      confirm: [
        '填写邀请码弹窗_确认邀请码',
        ['invite_code_save', 'invite_referral_code_submit'],
        ['submit_method', 'has_value', 'was_prefilled'],
      ],
      close: [
        '填写邀请码弹窗_关闭',
        ['invite_code_close', 'invite_referral_code_close'],
        [],
      ],
    },
  },
  app_download_qr_dialog: {
    name: 'App 下载二维码弹窗',
    params: [],
    buttons: {
      close: [
        'App 下载二维码弹窗_关闭',
        ['app_download_close', 'user_app_close'],
        [],
      ],
    },
  },
  captcha_challenge_dialog: {
    name: '人机验证挑战弹窗',
    params: ['entry'],
    buttons: {},
  },
  apple_authorization_dialog: {
    name: 'Apple 授权窗口',
    params: ['mode'],
    buttons: {},
  },
  workspace_settings_dialog: {
    name: '工作空间设置弹窗',
    params: ['initial_tab'],
    buttons: {
      billing_rules: ['工作空间设置弹窗_查看计费规则', [], []],
      credit_activity_retry: ['工作空间设置弹窗_重新加载积分流水', [], []],
      close: [
        '工作空间设置弹窗_关闭',
        ['settings_dialog_close', 'sidebar_settings_dialog_close_button'],
        [],
      ],
      select_section: [
        '工作空间设置弹窗_切换设置分类',
        ['settings_section_select', 'sidebar_settings_section_select_button'],
        [],
      ],
      upgrade: [
        '工作空间设置弹窗_前往套餐升级',
        ['settings_upgrade', 'sidebar_settings_upgrade_button'],
        [],
      ],
      task_resource: [
        '工作空间设置弹窗_查看任务资源',
        ['settings_task_resource', 'sidebar_settings_task_resource_button'],
        ['resource_id'],
      ],
      task_pagination: [
        '工作空间设置弹窗_切换任务分页',
        [
          'settings_task_pagination',
          'sidebar_settings_task_pagination_button',
          'settings_task_navigate',
        ],
        ['page'],
      ],
      open_create_api_key: [
        '工作空间设置弹窗_打开创建密钥窗口',
        ['settings_api_key_open', 'sidebar_settings_api_key_open_button'],
        [],
      ],
      toggle_api_key: [
        '工作空间设置弹窗_切换密钥显示',
        ['settings_api_key_toggle', 'sidebar_settings_api_key_toggle_button'],
        [],
      ],
      copy_api_key: [
        '工作空间设置弹窗_复制 API 密钥',
        ['settings_api_key_copy', 'sidebar_settings_api_key_copy_button'],
        [],
      ],
      open_edit_api_key: [
        '工作空间设置弹窗_编辑 API 密钥',
        ['settings_api_key_edit', 'sidebar_settings_api_key_edit_button'],
        [],
      ],
      open_delete_api_key: [
        '工作空间设置弹窗_删除 API 密钥',
        ['settings_api_key_delete', 'sidebar_settings_api_key_delete_button'],
        [],
      ],
      open_cancel_renewal: [
        '工作空间设置弹窗_申请取消自动续费',
        ['settings_renewal_cancel', 'sidebar_settings_renewal_cancel_button'],
        [],
      ],
      open_rename_workspace: [
        '工作空间设置弹窗_修改空间名称',
        ['settings_namespace_edit', 'sidebar_settings_namespace_edit_button'],
        [],
      ],
      open_leave_workspace: [
        '工作空间设置弹窗_退出空间',
        [
          'settings_namespace_remove',
          'sidebar_settings_namespace_remove_button',
        ],
        [],
      ],
      open_delete_workspace: [
        '工作空间设置弹窗_删除空间',
        [
          'settings_namespace_delete',
          'sidebar_settings_namespace_delete_button',
        ],
        [],
      ],
      open_unbind: [
        '工作空间设置弹窗_发起解绑',
        ['settings_binding_remove', 'sidebar_settings_binding_remove_button'],
        ['surface'],
      ],
      open_bind: [
        '工作空间设置弹窗_发起绑定',
        ['settings_binding_create', 'sidebar_settings_binding_create_button'],
        ['surface'],
      ],
      open_application_docs: [
        '工作空间设置弹窗_查看应用文档',
        [
          'settings_application_open',
          'sidebar_settings_application_open_button',
        ],
        [],
      ],
      select_theme: [
        '工作空间设置弹窗_选择主题',
        ['settings_theme_select', 'sidebar_settings_theme_select_button'],
        ['surface'],
      ],
      select_font: [
        '工作空间设置弹窗_选择字体',
        ['settings_font_select', 'sidebar_settings_font_select_button'],
        [],
      ],
      select_language: [
        '工作空间设置弹窗_选择语言',
        ['settings_language_select', 'sidebar_settings_language_select_button'],
        [],
      ],
      toggle_auto_tags: [
        '工作空间设置弹窗_切换自动标签',
        ['settings_autotag_toggle', 'sidebar_settings_autotag_toggle_button'],
        [],
      ],
      toggle_preview: [
        '工作空间设置弹窗_切换功能预览',
        ['settings_preview_toggle', 'sidebar_settings_preview_toggle_button'],
        [],
      ],
      select_member_role: [
        '工作空间设置弹窗_设置成员角色',
        ['settings_role_select', 'sidebar_settings_role_select_button'],
        [],
      ],
      open_remove_member: [
        '工作空间设置弹窗_移除成员',
        ['settings_member_remove', 'sidebar_settings_member_remove_button'],
        ['surface'],
      ],
      open_group_add_member: [
        '工作空间设置弹窗_打开成员组添加成员浮窗',
        ['settings_member_open', 'sidebar_settings_member_open_button'],
        [],
      ],
      select_member_tab: [
        '工作空间设置弹窗_切换成员标签',
        ['settings_member_select', 'sidebar_settings_member_select_button'],
        ['surface'],
      ],
      open_invite_members: [
        '工作空间设置弹窗_邀请空间成员',
        ['settings_member_create', 'sidebar_settings_member_create_button'],
        ['surface'],
      ],
      open_member_editor: [
        '工作空间设置弹窗_编辑成员信息',
        ['settings_member_edit', 'sidebar_settings_member_edit_button'],
        [],
      ],
      open_create_group: [
        '工作空间设置弹窗_新建成员组',
        ['settings_group_create', 'sidebar_settings_group_create_button'],
        [],
      ],
      toggle_invitation: [
        '工作空间设置弹窗_启用或关闭邀请链接',
        [
          'settings_invitation_toggle',
          'sidebar_settings_invitation_toggle_button',
        ],
        [],
      ],
      toggle_group: [
        '工作空间设置弹窗_展开或折叠成员组',
        ['settings_group_toggle', 'sidebar_settings_group_toggle_button'],
        [],
      ],
      copy_group_invitation: [
        '工作空间设置弹窗_复制成员组邀请链接',
        ['settings_group_copy', 'sidebar_settings_group_copy_button'],
        [],
      ],
      open_edit_group: [
        '工作空间设置弹窗_编辑成员组',
        ['settings_group_edit', 'sidebar_settings_group_edit_button'],
        [],
      ],
      open_delete_group: [
        '工作空间设置弹窗_打开删除成员组确认框',
        ['settings_group_open', 'sidebar_settings_group_open_button'],
        [],
      ],
      copy_invitation: [
        '工作空间设置弹窗_复制邀请链接',
        ['settings_invitation_copy', 'sidebar_settings_invitation_copy_button'],
        [],
      ],
      open_cancel_task: [
        '工作空间设置弹窗_发起取消任务',
        ['settings_task_cancel', 'sidebar_settings_task_cancel_button'],
        [],
      ],
      task_retry: [
        '工作空间设置弹窗_重试任务',
        ['settings_task_retry', 'sidebar_settings_task_retry_button'],
        ['surface'],
      ],
      task_select: [
        '工作空间设置弹窗_选择任务',
        ['settings_task_select', 'sidebar_settings_task_select_button'],
        [],
      ],
      task_refresh: [
        '工作空间设置弹窗_刷新任务列表',
        ['settings_task_refresh', 'sidebar_settings_task_refresh_button'],
        [],
      ],
      help: [
        '工作空间设置弹窗_查看帮助',
        ['settings_help_open', 'sidebar_settings_help_open_button'],
        [],
      ],
      open_username: [
        '工作空间设置弹窗_修改用户名',
        ['settings_username_edit', 'sidebar_settings_username_edit_button'],
        [],
      ],
      open_password: [
        '工作空间设置弹窗_修改密码',
        ['settings_password_edit', 'sidebar_settings_password_edit_button'],
        [],
      ],
      open_phone: [
        '工作空间设置弹窗_更改手机号',
        ['settings_phone_edit', 'sidebar_settings_phone_edit_button'],
        [],
      ],
      open_email: [
        '工作空间设置弹窗_更改邮箱',
        ['settings_email_edit', 'sidebar_settings_email_edit_button'],
        [],
      ],
      open_delete_account: [
        '工作空间设置弹窗_注销账号',
        ['settings_account_delete', 'sidebar_settings_account_delete_button'],
        [],
      ],
      copy_device_id: [
        '工作空间设置弹窗_复制设备标识',
        [
          'local_runtime_device_copy',
          'sidebar_local_runtime_device_copy_button',
        ],
        [],
      ],
      open_device_remove: [
        '工作空间设置弹窗_移除设备',
        [
          'local_runtime_device_remove',
          'sidebar_local_runtime_device_remove_button',
        ],
        [],
      ],
      refresh_executions: [
        '工作空间设置弹窗_刷新执行列表',
        [
          'local_runtime_list_refresh',
          'sidebar_local_runtime_list_refresh_button',
        ],
        [],
      ],
      open_execution: [
        '工作空间设置弹窗_打开执行详情',
        [
          'local_runtime_execution_select',
          'sidebar_local_runtime_execution_select_button',
        ],
        [],
      ],
      execution_page: [
        '工作空间设置弹窗_切换执行列表分页',
        [
          'local_runtime_list_navigate',
          'sidebar_local_runtime_list_navigate_button',
        ],
        [],
      ],
      open_device_rename: [
        '工作空间设置弹窗_修改设备名称',
        [
          'local_runtime_device_edit',
          'sidebar_local_runtime_device_edit_button',
        ],
        [],
      ],
      open_invite: [
        '工作空间设置弹窗_打开邀请成员弹窗',
        [
          'sidebar_invite_members',
          'sidebar_invite_members_button',
          'sidebar_invite_open',
        ],
        [],
      ],
      open_authorized_resource: [
        '工作空间设置弹窗_打开密钥授权资源',
        ['settings_api_resource', 'sidebar_settings_api_resource_button'],
        ['resource_id'],
      ],
    },
  },
  workspace_create_dialog: {
    name: '创建空间弹窗',
    params: [],
    buttons: {
      submit: [
        '创建空间弹窗_创建空间',
        [
          'settings_namespace_submit',
          'sidebar_settings_namespace_submit_button',
        ],
        ['has_value'],
      ],
    },
  },
  workspace_resource_search_dialog: {
    name: '资源搜索弹窗',
    params: [],
    buttons: {
      select_result: [
        '资源搜索弹窗_打开资源搜索结果',
        [
          'sidebar_search_result',
          'sidebar_search_result_button',
          'search_result_select',
        ],
        ['resource_id'],
      ],
      add_filter: [
        '资源搜索弹窗_添加搜索条件',
        [
          'sidebar_search_filter_add',
          'sidebar_search_filter_add_button',
          'search_filter_create',
        ],
        [],
      ],
      remove_filter: [
        '资源搜索弹窗_移除搜索条件',
        [
          'sidebar_search_filter_remove',
          'sidebar_search_filter_remove_button',
          'search_filter_remove',
        ],
        [],
      ],
      select_filter: [
        '资源搜索弹窗_选择搜索条件',
        [
          'sidebar_search_filter_select',
          'sidebar_search_filter_select_button',
          'search_filter_select',
        ],
        [],
      ],
      select_date: [
        '资源搜索弹窗_选择搜索日期',
        [
          'sidebar_search_date',
          'sidebar_search_date_button',
          'search_date_open',
        ],
        [],
      ],
    },
  },
  conversation_search_dialog: {
    name: '搜索对话弹窗',
    params: ['entry'],
    buttons: {
      select_result: [
        '搜索对话弹窗_打开搜索到的对话',
        [
          'sidebar_conversation_result',
          'sidebar_conversation_result_button',
          'chat_conversation_select',
        ],
        ['chat_id'],
      ],
    },
  },
  notification_center_dialog: {
    name: '通知中心弹窗',
    params: [],
    buttons: {
      select_filter: [
        '通知中心弹窗_切换通知筛选',
        [
          'sidebar_notification_filter',
          'sidebar_notification_filter_button',
          'notification_filter_select',
        ],
        ['filter'],
      ],
      refresh: [
        '通知中心弹窗_刷新通知列表',
        [
          'sidebar_notification_refresh',
          'sidebar_notification_refresh_button',
          'notification_list_refresh',
        ],
        [],
      ],
      read_all: [
        '通知中心弹窗_全部标记为已读',
        [
          'sidebar_notification_read_all',
          'sidebar_notification_read_all_button',
          'notification_list_confirm',
        ],
        [],
      ],
      select_item: [
        '通知中心弹窗_查看通知',
        [
          'sidebar_notification_item',
          'sidebar_notification_item_button',
          'notification_item_open',
        ],
        ['notification_id'],
      ],
      close: [
        '通知中心弹窗_关闭',
        ['sidebar_notification_close', 'sidebar_notification_close_button'],
        [],
      ],
    },
  },
  notification_detail_dialog: {
    name: '普通通知详情弹窗',
    params: ['notification_id'],
    buttons: {
      close: [
        '普通通知详情弹窗_关闭',
        ['sidebar_notification_close', 'sidebar_notification_close_button'],
        [],
      ],
    },
  },
  system_notification_detail_dialog: {
    name: '系统通知详情弹窗',
    params: ['notification_id'],
    buttons: {
      close: [
        '系统通知详情弹窗_关闭',
        ['sidebar_notification_close', 'sidebar_notification_close_button'],
        [],
      ],
      back: [
        '系统通知详情弹窗_返回通知列表',
        [
          'sidebar_notification_back',
          'sidebar_notification_back_button',
          'notification_detail_navigate',
        ],
        [],
      ],
      toggle_tag: [
        '系统通知详情弹窗_展开或收起标签',
        [
          'sidebar_notification_tag',
          'sidebar_notification_tag_button',
          'notification_tag_toggle',
        ],
        [],
      ],
    },
  },
  workspace_member_invite_dialog: {
    name: '邀请空间成员弹窗',
    params: ['entry'],
    buttons: {
      select_role: [
        '邀请空间成员弹窗_选择角色',
        ['settings_role_select', 'sidebar_settings_role_select_button'],
        [],
      ],
      select_permission: [
        '邀请空间成员弹窗_选择权限',
        [
          'settings_permission_select',
          'sidebar_settings_permission_select_button',
        ],
        ['role'],
      ],
      submit: [
        '邀请空间成员弹窗_发送邀请',
        [
          'settings_invitation_submit',
          'sidebar_settings_invitation_submit_button',
        ],
        ['role', 'permission'],
      ],
      supported_email: [
        '邀请空间成员弹窗_查看支持的邮箱',
        ['sidebar_supported_email', 'sidebar_supported_email_button'],
        [],
      ],
    },
  },
  workspace_invite_link_dialog: {
    name: '空间邀请链接弹窗',
    params: [],
    buttons: {
      select_role: [
        '空间邀请链接弹窗_选择角色',
        ['settings_role_select', 'sidebar_settings_role_select_button'],
        [],
      ],
      select_permission: [
        '空间邀请链接弹窗_选择权限',
        [
          'settings_permission_select',
          'sidebar_settings_permission_select_button',
        ],
        ['role'],
      ],
    },
  },
  trash_dialog: {
    name: '回收站浮窗',
    params: [],
    buttons: {
      toggle_section: [
        '回收站浮窗_切换回收站分区',
        [
          'sidebar_trash_toggle',
          'sidebar_trash_toggle_button',
          'trash_section_toggle',
        ],
        [],
      ],
      open_delete: [
        '回收站浮窗_彻底删除资源',
        [
          'sidebar_trash_delete',
          'sidebar_trash_delete_button',
          'trash_item_delete',
        ],
        ['resource_id'],
      ],
      open_clear: [
        '回收站浮窗_清空回收站',
        [
          'sidebar_trash_clear',
          'sidebar_trash_clear_button',
          'trash_list_delete',
        ],
        [],
      ],
      restore: [
        '回收站浮窗_恢复资源',
        [
          'sidebar_trash_restore',
          'sidebar_trash_restore_button',
          'trash_restore_confirm',
        ],
        ['resource_id'],
      ],
    },
  },
  trash_permanent_delete_dialog: {
    name: '永久删除确认弹窗',
    params: ['mode', 'resource_id'],
    buttons: {
      confirm: [
        '永久删除确认弹窗_确认彻底删除',
        [
          'sidebar_trash_confirm',
          'sidebar_trash_confirm_button',
          'trash_item_confirm',
        ],
        [],
      ],
      cancel: [
        '永久删除确认弹窗_取消删除',
        [
          'sidebar_trash_cancel',
          'sidebar_trash_cancel_button',
          'trash_item_cancel',
        ],
        [],
      ],
    },
  },
  folder_name_dialog: {
    name: '文件夹名称弹窗',
    params: ['mode', 'resource_id'],
    buttons: {
      cancel: [
        '文件夹名称弹窗_取消',
        ['sidebar_folder_cancel', 'sidebar_folder_cancel_button'],
        [],
      ],
      save: [
        '文件夹名称弹窗_保存文件夹名称',
        ['sidebar_folder_save', 'sidebar_folder_save_button'],
        ['has_value'],
      ],
      create: [
        '文件夹名称弹窗_创建文件夹',
        ['sidebar_folder_create', 'sidebar_folder_create_button'],
        ['has_value'],
      ],
    },
  },
  sidebar_add_link_dialog: {
    name: '添加资源链接弹窗',
    params: ['parent_id'],
    buttons: {
      remove: [
        '添加资源链接弹窗_移除待导入链接',
        ['sidebar_link_remove', 'sidebar_link_remove_button'],
        [],
      ],
      cancel: [
        '添加资源链接弹窗_取消导入',
        ['sidebar_link_cancel', 'sidebar_link_cancel_button'],
        [],
      ],
      save: [
        '添加资源链接弹窗_保存链接',
        ['sidebar_link_save', 'sidebar_link_save_button'],
        ['has_value'],
      ],
    },
  },
  resource_batch_create_dialog: {
    name: '批量创建资源弹窗',
    params: [],
    buttons: {
      cancel: [
        '批量创建资源弹窗_取消',
        ['sidebar_folder_cancel', 'sidebar_folder_cancel_button'],
        [],
      ],
      create: [
        '批量创建资源弹窗_确认批量创建',
        ['sidebar_folder_create', 'sidebar_folder_create_button'],
        ['has_value', 'target_id'],
      ],
    },
  },
  resource_batch_delete_dialog: {
    name: '批量删除资源确认弹窗',
    params: ['selected_count'],
    buttons: {
      cancel: [
        '批量删除资源确认弹窗_取消',
        ['sidebar_batch_cancel', 'sidebar_batch_cancel_button'],
        [],
      ],
      confirm: [
        '批量删除资源确认弹窗_确认批量删除',
        ['sidebar_batch_confirm', 'sidebar_batch_confirm_button'],
        [],
      ],
    },
  },
  resource_move_dialog: {
    name: '移动资源位置弹窗',
    params: ['mode', 'selected_count'],
    buttons: {
      confirm: [
        '移动资源位置弹窗_确认目标位置',
        ['move_confirm', 'resource_move_confirm'],
        [],
      ],
    },
  },
  resource_move_confirm_dialog: {
    name: '移动资源确认弹窗',
    params: ['selected_count', 'target_id'],
    buttons: {
      cancel: [
        '移动资源确认弹窗_取消移动',
        ['sidebar_move_cancel', 'sidebar_move_cancel_button'],
        [],
      ],
      confirm: [
        '移动资源确认弹窗_确认移动',
        ['sidebar_move_confirm', 'sidebar_move_confirm_button'],
        [],
      ],
    },
  },
  manual_sort_confirm_dialog: {
    name: '切换手动排序确认弹窗',
    params: [],
    buttons: {
      confirm: [
        '切换手动排序确认弹窗_确认切换手动排序',
        ['sidebar_sort_confirm', 'sidebar_sort_confirm_button'],
        [],
      ],
      cancel: [
        '切换手动排序确认弹窗_取消',
        ['sidebar_sort_cancel', 'sidebar_sort_cancel_button'],
        [],
      ],
    },
  },
  smart_folder_form_dialog: {
    name: '智能文件夹设置弹窗',
    params: ['mode', 'resource_id'],
    buttons: {
      select_condition: [
        '智能文件夹设置弹窗_选择条件',
        ['sidebar_smart_folder_select', 'sidebar_smart_folder_select_button'],
        [],
      ],
      save: [
        '智能文件夹设置弹窗_保存',
        ['sidebar_folder_save', 'sidebar_folder_save_button'],
        ['mode', 'match_mode', 'condition_count', 'owner_scope', 'root_scope'],
      ],
      cancel: [
        '智能文件夹设置弹窗_取消',
        ['sidebar_folder_cancel', 'sidebar_folder_cancel_button'],
        [],
      ],
    },
  },
  smart_folder_discard_dialog: {
    name: '放弃智能文件夹更改确认弹窗',
    params: [],
    buttons: {
      confirm: [
        '放弃智能文件夹更改确认弹窗_确认放弃更改',
        ['sidebar_folder_confirm', 'sidebar_folder_confirm_button'],
        [],
      ],
      cancel: [
        '放弃智能文件夹更改确认弹窗_继续编辑',
        ['sidebar_folder_cancel', 'sidebar_folder_cancel_button'],
        [],
      ],
    },
  },
  smart_folder_trash_dialog: {
    name: '删除智能文件夹确认弹窗',
    params: ['resource_id'],
    buttons: {
      confirm: [
        '删除智能文件夹确认弹窗_确认删除',
        ['sidebar_folder_delete', 'sidebar_folder_delete_button'],
        ['resource_id'],
      ],
      cancel: [
        '删除智能文件夹确认弹窗_取消',
        ['sidebar_folder_cancel', 'sidebar_folder_cancel_button'],
        [],
      ],
    },
  },
  rss_folder_form_dialog: {
    name: '订阅文件夹设置弹窗',
    params: ['mode', 'resource_id'],
    buttons: {
      remove_feed: [
        '订阅文件夹设置弹窗_移除订阅源',
        ['sidebar_feed_delete', 'sidebar_feed_delete_button'],
        [],
      ],
      save: [
        '订阅文件夹设置弹窗_保存',
        ['sidebar_folder_save', 'sidebar_folder_save_button'],
        ['mode', 'feed_count'],
      ],
      cancel: [
        '订阅文件夹设置弹窗_取消',
        ['sidebar_folder_cancel', 'sidebar_folder_cancel_button'],
        [],
      ],
      add_feed: [
        '订阅文件夹设置弹窗_添加订阅源',
        ['sidebar_feed_create', 'sidebar_feed_create_button'],
        [],
      ],
    },
  },
  rss_folder_discard_dialog: {
    name: '放弃订阅文件夹更改确认弹窗',
    params: [],
    buttons: {
      confirm: [
        '放弃订阅文件夹更改确认弹窗_确认放弃更改',
        ['sidebar_folder_confirm', 'sidebar_folder_confirm_button'],
        [],
      ],
      cancel: [
        '放弃订阅文件夹更改确认弹窗_继续编辑',
        ['sidebar_folder_cancel', 'sidebar_folder_cancel_button'],
        [],
      ],
    },
  },
  chat_rename_dialog: {
    name: '重命名对话弹窗',
    params: ['chat_id', 'entry'],
    buttons: {
      save: [
        '重命名对话弹窗_保存对话名称',
        ['rename_save', 'chat_title_save', 'chat_conversation_save'],
        ['chat_id', 'has_value'],
      ],
    },
  },
  chat_delete_dialog: {
    name: '删除对话确认弹窗',
    params: ['chat_id', 'entry'],
    buttons: {
      confirm: [
        '删除对话确认弹窗_确认删除对话',
        ['delete_confirm', 'chat_conversation_confirm', 'chat_history_confirm'],
        ['chat_id'],
      ],
    },
  },
  paywall_dialog: {
    name: '套餐权益提示弹窗',
    params: ['scene', 'trigger'],
    buttons: {},
  },
  copilot_overlay_dialog: {
    name: '对话侧栏浮窗',
    params: [],
    buttons: {
      collapse: [
        '对话侧栏浮窗_收起面板',
        ['copilot_collapse', 'copilot_panel_collapse_button'],
        [],
      ],
      expand: [
        '对话侧栏浮窗_展开为完整对话',
        ['copilot_expand', 'copilot_panel_expand_button'],
        [],
      ],
      send: ['对话侧栏浮窗_发送消息', [], ['has_value', 'image_count']],
      stop: ['对话侧栏浮窗_停止回复', [], []],
      like: ['对话侧栏浮窗_喜欢', [], feedbackFields],
      dislike: ['对话侧栏浮窗_不喜欢', [], feedbackFields],
      open_thinking: ['对话侧栏浮窗_打开思考设置', ['thinking_level'], []],
      open_resource_picker: [
        '对话侧栏浮窗_打开资源选择',
        ['context_picker'],
        [],
      ],
      upload_image: ['对话侧栏浮窗_添加图片', [], []],
      remove_image: ['对话侧栏浮窗_移除待发送图片', [], []],
      remove_context: ['对话侧栏浮窗_移除上下文资源', [], ['resource_id']],
      open_context: [
        '对话侧栏浮窗_查看上下文资源',
        ['context_open'],
        ['resource_id'],
      ],
      open_tools: ['对话侧栏浮窗_打开工具菜单', ['tool_menu'], []],
      toggle_tool: ['对话侧栏浮窗_切换工具', ['tool_toggle'], ['tool']],
      open_approval: ['对话侧栏浮窗_打开审批模式', ['approval_mode'], []],
      select_approval: [
        '对话侧栏浮窗_选择审批模式',
        ['approval_select'],
        ['mode'],
      ],
      open_mode: ['对话侧栏浮窗_打开对话模式', ['chat_mode'], []],
      select_mode: [
        '对话侧栏浮窗_选择对话模式',
        ['chat_mode_select'],
        ['mode'],
      ],
      copy_message: ['对话侧栏浮窗_复制消息', ['message_copy'], ['message_id']],
      edit_message: ['对话侧栏浮窗_编辑消息', ['message_edit'], ['message_id']],
      save_message: [
        '对话侧栏浮窗_保存消息编辑',
        ['message_save'],
        ['message_id', 'has_value'],
      ],
      cancel_message_edit: [
        '对话侧栏浮窗_取消消息编辑',
        ['message_cancel'],
        ['message_id'],
      ],
      retry_message: [
        '对话侧栏浮窗_重试回复',
        ['message_retry'],
        ['message_id'],
      ],
      preview_message_image: [
        '对话侧栏浮窗_预览消息图片',
        ['image_preview'],
        ['message_id'],
      ],
      open_citations: [
        '对话侧栏浮窗_查看引用来源',
        ['citation_open'],
        ['message_id'],
      ],
      previous_message: [
        '对话侧栏浮窗_上一条消息分支',
        ['message_previous'],
        ['message_id'],
      ],
      next_message: [
        '对话侧栏浮窗_下一条消息分支',
        ['message_next'],
        ['message_id'],
      ],
      toggle_reasoning: [
        '对话侧栏浮窗_展开或折叠思考过程',
        ['reasoning_toggle'],
        ['message_id'],
      ],
      toggle_calls: [
        '对话侧栏浮窗_展开或折叠工具调用',
        ['tools_toggle'],
        ['message_id'],
      ],
      select_decision: ['对话侧栏浮窗_选择待确认项', ['decision_select'], []],
      submit_decision: [
        '对话侧栏浮窗_提交决策',
        ['decision_submit'],
        ['decision_count', 'approved_count', 'rejected_count'],
      ],
      confirm_decision: ['对话侧栏浮窗_确认执行', ['decision_confirm'], []],
      cancel_decision: ['对话侧栏浮窗_取消执行', ['decision_cancel'], []],
      retry_decision: ['对话侧栏浮窗_重试决策', ['decision_retry'], []],
      navigate_decision: [
        '对话侧栏浮窗_切换决策问题',
        ['decision_navigate'],
        ['direction'],
      ],
      scroll_bottom: ['对话侧栏浮窗_跳到对话底部', [], []],
      new_chat: ['对话侧栏浮窗_新建对话', [], []],
      open_history: ['对话侧栏浮窗_打开对话历史', ['history'], []],
      search: ['对话侧栏浮窗_搜索对话', [], []],
      open_conversation: ['对话侧栏浮窗_打开对话', [], ['chat_id']],
      open_rename: ['对话侧栏浮窗_重命名对话', ['rename'], ['chat_id']],
      open_delete: ['对话侧栏浮窗_删除对话', ['delete'], ['chat_id']],
      message_index: ['对话侧栏浮窗_定位到消息', [], ['message_id']],
      open_message_resource: [
        '对话侧栏浮窗_查看消息引用的资源',
        ['resource'],
        ['resource_id'],
      ],
      open_message_content: [
        '对话侧栏浮窗_打开消息正文站内链接',
        ['message_content'],
        [],
      ],
      pagination: ['对话侧栏浮窗_切换对话分页', [], ['page']],
      more: ['对话侧栏浮窗_更多对话操作', [], ['chat_id']],
      next_question: ['对话侧栏浮窗_切换推荐问题', ['recommendation_next'], []],
      select_question: [
        '对话侧栏浮窗_选择推荐问题',
        ['recommendation_select'],
        [],
      ],
      credit_details: ['对话侧栏浮窗_查看额度详情', ['credits'], []],
      upgrade: ['对话侧栏浮窗_升级套餐', [], []],
      retry_history: ['对话侧栏浮窗_重试对话列表', ['retry'], []],
      retry_details: ['对话侧栏浮窗_重新加载执行详情', ['details_retry'], []],
      close_balance: ['对话侧栏浮窗_关闭余额提醒', ['balance_close'], []],
      balance_action: ['对话侧栏浮窗_处理余额不足提醒', [], ['action']],
    },
  },
  mobile_sidebar_dialog: {
    name: '移动端侧边栏抽屉',
    params: ['surface'],
    buttons: {
      workspace_invite_members: [
        '移动端侧边栏抽屉_邀请空间成员',
        ['sidebar_invite_members', 'sidebar_invite_members_button'],
        [],
      ],
      workspace_resource_tab: [
        '移动端侧边栏抽屉_资源标签',
        ['sidebar_resource_tab'],
        [],
      ],
      workspace_chat_tab: [
        '移动端侧边栏抽屉_对话标签',
        ['sidebar_chat_tab'],
        [],
      ],
      workspace_resource_item: [
        '移动端侧边栏抽屉_资源项',
        ['sidebar_resource_item'],
        ['resource_id'],
      ],
      workspace_chat_home: [
        '移动端侧边栏抽屉_打开对话首页',
        ['sidebar_chat_home', 'sidebar_chat_home_button'],
        [],
      ],
      workspace_chat_history: [
        '移动端侧边栏抽屉_打开历史对话',
        ['sidebar_chat_history', 'sidebar_chat_history_button'],
        [],
      ],
      workspace_chat_item: [
        '移动端侧边栏抽屉_打开对话',
        ['sidebar_chat_item', 'sidebar_chat_item_button'],
        ['chat_id'],
      ],
      workspace_chat_new: [
        '移动端侧边栏抽屉_新建对话',
        ['sidebar_chat_new', 'sidebar_chat_new_button'],
        [],
      ],
      workspace_chat_search: [
        '移动端侧边栏抽屉_搜索对话',
        ['sidebar_chat_search', 'sidebar_chat_search_button'],
        [],
      ],
      workspace_chat_refresh: [
        '移动端侧边栏抽屉_刷新对话列表',
        ['sidebar_chat_refresh', 'sidebar_chat_refresh_button'],
        [],
      ],
      workspace_notifications: [
        '移动端侧边栏抽屉_打开通知',
        ['sidebar_notifications', 'sidebar_notifications_button'],
        [],
      ],
      workspace_referral: [
        '移动端侧边栏抽屉_打开邀请有礼',
        ['sidebar_referral', 'sidebar_referral_button'],
        [],
      ],
      workspace_community: [
        '移动端侧边栏抽屉_打开社区',
        ['sidebar_community', 'sidebar_community_button'],
        [],
      ],
      workspace_collapse: [
        '移动端侧边栏抽屉_展开或收起工作空间侧边栏',
        ['sidebar_collapse', 'sidebar_collapse_button'],
        [],
      ],
      workspace_docs: [
        '移动端侧边栏抽屉_使用文档',
        ['sidebar_docs', 'sidebar_docs_button'],
        [],
      ],
      workspace_download: [
        '移动端侧边栏抽屉_下载 App',
        ['sidebar_download', 'sidebar_download_button'],
        [],
      ],
      workspace_feedback: [
        '移动端侧边栏抽屉_意见反馈',
        ['sidebar_feedback', 'sidebar_feedback_button'],
        [],
      ],
      workspace_pricing: [
        '移动端侧边栏抽屉_套餐价格',
        ['sidebar_pricing', 'sidebar_pricing_button'],
        [],
      ],
      workspace_workspace_upgrade: [
        '移动端侧边栏抽屉_空间切换菜单升级入口',
        ['sidebar_workspace_upgrade', 'sidebar_workspace_upgrade_button'],
        [],
      ],
      workspace_contact: [
        '移动端侧边栏抽屉_联系我们',
        ['sidebar_contact', 'sidebar_contact_button'],
        [],
      ],
      workspace_switch_workspace: [
        '移动端侧边栏抽屉_打开空间切换菜单',
        ['sidebar_switch_workspace', 'sidebar_switch_workspace_button'],
        [],
      ],
      share_collapse: [
        '移动端侧边栏抽屉_展开或收起分享侧边栏',
        ['share_sidebar_collapse', 'share_sidebar_collapse_button'],
        [],
      ],
      share_chat: [
        '移动端侧边栏抽屉_打开分享对话',
        ['share_sidebar_chat', 'share_sidebar_chat_button'],
        [],
      ],
      share_resource: [
        '移动端侧边栏抽屉_打开分享资源',
        ['share_sidebar_resource', 'share_sidebar_resource_button'],
        ['resource_id'],
      ],
      share_node_toggle: [
        '移动端侧边栏抽屉_展开或收起文件夹',
        ['share_sidebar_node_toggle', 'share_sidebar_node_toggle_button'],
        ['resource_id'],
      ],
      share_section_toggle: [
        '移动端侧边栏抽屉_展开或收起分享资源分区',
        ['share_sidebar_section_toggle', 'share_sidebar_section_toggle_button'],
        [],
      ],
      share_context_add: [
        '移动端侧边栏抽屉_添加资源到对话上下文',
        ['share_sidebar_context_add', 'share_sidebar_context_add_button'],
        ['resource_id'],
      ],
      workspace_search: [
        '移动端侧边栏抽屉_搜索资源',
        ['sidebar_search', 'sidebar_search_button'],
        [],
      ],
      workspace_refresh_resources: [
        '移动端侧边栏抽屉_刷新资源树',
        ['sidebar_refresh_resources', 'sidebar_refresh_resources_button'],
        [],
      ],
      workspace_settings: [
        '移动端侧边栏抽屉_打开设置',
        ['sidebar_settings', 'sidebar_settings_button'],
        [],
      ],
      workspace_namespace_create: [
        '移动端侧边栏抽屉_创建空间',
        ['sidebar_namespace_create', 'sidebar_namespace_create_button'],
        [],
      ],
      workspace_namespace_select: [
        '移动端侧边栏抽屉_切换到指定空间',
        ['sidebar_namespace_select', 'sidebar_namespace_select_button'],
        ['namespace_id'],
      ],
      workspace_upgrade: [
        '移动端侧边栏抽屉_升级空间套餐',
        ['sidebar_upgrade', 'sidebar_upgrade_button'],
        [],
      ],
      workspace_section_toggle: [
        '移动端侧边栏抽屉_展开或收起工作空间资源分区',
        ['sidebar_section_expand', 'sidebar_section_toggle_button'],
        [],
      ],
      workspace_section_menu: [
        '移动端侧边栏抽屉_打开资源分区菜单',
        ['sidebar_section_menu', 'sidebar_section_menu_button'],
        [],
      ],
      workspace_node_toggle: [
        '移动端侧边栏抽屉_展开或收起资源节点',
        ['sidebar_node_expand', 'sidebar_node_toggle_button'],
        ['resource_id'],
      ],
      workspace_folder_create: [
        '移动端侧边栏抽屉_新建文件夹',
        ['sidebar_folder_create', 'sidebar_folder_create_button'],
        [],
      ],
      workspace_file_create: [
        '移动端侧边栏抽屉_新建文档',
        ['sidebar_file_create', 'sidebar_file_create_button'],
        [],
      ],
      workspace_file_upload: [
        '移动端侧边栏抽屉_上传文件',
        ['sidebar_file_upload', 'sidebar_file_upload_button'],
        [],
      ],
      workspace_resource_rename: [
        '移动端侧边栏抽屉_编辑资源',
        ['sidebar_resource_rename', 'sidebar_resource_rename_button'],
        ['resource_id'],
      ],
      workspace_resource_delete: [
        '移动端侧边栏抽屉_删除资源',
        ['sidebar_resource_delete', 'sidebar_resource_delete_button'],
        ['resource_id'],
      ],
      workspace_smart_folder_create: [
        '移动端侧边栏抽屉_创建智能文件夹',
        ['sidebar_smart_folder_create', 'sidebar_smart_folder_create_button'],
        [],
      ],
      workspace_rss_folder_create: [
        '移动端侧边栏抽屉_创建订阅文件夹',
        ['sidebar_rss_folder_create', 'sidebar_rss_folder_create_button'],
        [],
      ],
      workspace_feed_create: [
        '移动端侧边栏抽屉_添加订阅源',
        ['sidebar_feed_create', 'sidebar_feed_create_button'],
        [],
      ],
      workspace_link_open: [
        '移动端侧边栏抽屉_添加链接',
        ['sidebar_link_open', 'sidebar_link_open_button'],
        [],
      ],
      workspace_selection_toggle: [
        '移动端侧边栏抽屉_切换多选模式',
        ['sidebar_selection_toggle', 'sidebar_selection_toggle_button'],
        [],
      ],
      workspace_selection_select: [
        '移动端侧边栏抽屉_选中资源项',
        ['sidebar_selection_select', 'sidebar_selection_select_button'],
        ['resource_id'],
      ],
      workspace_selection_cancel: [
        '移动端侧边栏抽屉_退出多选',
        ['sidebar_selection_cancel', 'sidebar_selection_cancel_button'],
        [],
      ],
      workspace_batch_create: [
        '移动端侧边栏抽屉_批量创建',
        ['sidebar_batch_create', 'sidebar_batch_create_button'],
        [],
      ],
      workspace_batch_delete: [
        '移动端侧边栏抽屉_批量删除',
        ['sidebar_batch_delete', 'sidebar_batch_delete_button'],
        [],
      ],
      workspace_move_open: [
        '移动端侧边栏抽屉_移动所选资源',
        ['sidebar_move_open', 'sidebar_move_open_button'],
        [],
      ],
      workspace_sort_open: [
        '移动端侧边栏抽屉_打开排序菜单',
        ['sidebar_sort_open', 'sidebar_sort_open_button'],
        [],
      ],
      workspace_sort_select: [
        '移动端侧边栏抽屉_选择排序方式',
        ['sidebar_sort_select', 'sidebar_sort_select_button'],
        ['sort'],
      ],
      workspace_trash_open: [
        '移动端侧边栏抽屉_打开回收站',
        ['sidebar_trash_open', 'sidebar_trash_open_button'],
        [],
      ],
      workspace_resource_edit: [
        '移动端侧边栏抽屉_进入资源编辑',
        ['sidebar_resource_edit', 'sidebar_resource_edit_button'],
        ['resource_id'],
      ],
      workspace_locate_source: [
        '移动端侧边栏抽屉_定位原资源',
        ['sidebar_locate_source', 'sidebar_locate_source_button'],
        ['resource_id'],
      ],
      workspace_context_add: [
        '移动端侧边栏抽屉_将资源加入对话',
        ['sidebar_context_add', 'sidebar_context_add_button'],
        ['resource_id'],
      ],
      workspace_context_add_all: [
        '移动端侧边栏抽屉_将全部子项加入对话',
        ['sidebar_context_add_all', 'sidebar_context_add_all_button'],
        ['resource_id'],
      ],
      workspace_batch_context_add: [
        '移动端侧边栏抽屉_将所选项加入对话',
        ['sidebar_batch_context_add', 'sidebar_batch_context_add_button'],
        [],
      ],
      workspace_batch_move: [
        '移动端侧边栏抽屉_批量移动资源',
        ['sidebar_batch_move', 'sidebar_batch_move_button'],
        [],
      ],
      share_resource_menu: [
        '移动端侧边栏抽屉_打开资源操作菜单',
        ['share_sidebar_resource_menu', 'share_sidebar_resource_menu_button'],
        ['resource_id'],
      ],
      share_context_add_all: [
        '移动端侧边栏抽屉_将所有子资源加入对话',
        [
          'share_sidebar_context_add_all',
          'share_sidebar_context_add_all_button',
        ],
        ['resource_id'],
      ],
    },
  },
  chat_resource_picker_dialog: {
    name: '对话上下文资源选择弹窗',
    params: [],
    buttons: {
      select_resource: [
        '对话上下文资源选择弹窗_选择资源',
        ['picker_item', 'resource_picker_select'],
        ['resource_id'],
      ],
      toggle_folder: [
        '对话上下文资源选择弹窗_展开或收起文件夹',
        ['picker_folder', 'resource_picker_toggle'],
        ['resource_id'],
      ],
    },
  },
  chat_thinking_settings_dialog: {
    name: '模型与思考级别浮窗',
    params: [],
    buttons: {
      select_level: [
        '模型与思考级别浮窗_选择思考级别',
        ['thinking_select', 'chat_thinking_select'],
        ['level'],
      ],
      open_models: [
        '模型与思考级别浮窗_打开模型列表',
        ['model_menu', 'chat_model_open'],
        [],
      ],
      select_model: [
        '模型与思考级别浮窗_选择模型',
        ['model_select', 'chat_model_select'],
        ['model'],
      ],
      refresh_models: [
        '模型与思考级别浮窗_刷新模型列表',
        ['model_refresh', 'chat_model_refresh'],
        [],
      ],
      close_models: [
        '模型与思考级别浮窗_关闭模型列表',
        ['model_close', 'chat_model_close'],
        [],
      ],
    },
  },
  chat_import_destination_dialog: {
    name: '链接导入位置选择弹窗',
    params: [],
    buttons: {
      select_destination: [
        '链接导入位置选择弹窗_选择导入位置',
        ['picker_item', 'resource_picker_select'],
        ['resource_id'],
      ],
      toggle_folder: [
        '链接导入位置选择弹窗_展开或收起文件夹',
        ['picker_folder', 'resource_picker_toggle'],
        ['resource_id'],
      ],
    },
  },
  chat_citations_dialog: {
    name: '对话引用来源抽屉',
    params: ['message_id'],
    buttons: {
      open_source: [
        '对话引用来源抽屉_打开站内引用来源',
        ['citation_source', 'resource'],
        [],
      ],
    },
  },
  image_preview_dialog: {
    name: '图片预览弹窗',
    params: ['entry'],
    buttons: {},
  },
  comment_compose_dialog: {
    name: '撰写资源批注弹窗',
    params: [],
    buttons: {
      submit: [
        '撰写资源批注弹窗_发送评论',
        ['comment_submit'],
        ['has_value', 'has_attachment'],
      ],
      cancel: ['撰写资源批注弹窗_取消编辑', ['comment_cancel'], []],
      mention: ['撰写资源批注弹窗_选择提及成员', ['comment_mention'], []],
      remove_image: [
        '撰写资源批注弹窗_移除待发送图片',
        ['comment_image_remove'],
        [],
      ],
      preview_image: ['撰写资源批注弹窗_预览评论图片', ['comment_image'], []],
    },
  },
  resource_comments_overlay_dialog: {
    name: '资源评论浮窗',
    params: ['resource_id'],
    buttons: {
      close: ['资源评论浮窗_收起评论', ['comments_close'], []],
      reply: ['资源评论浮窗_回复评论', ['comment_reply'], ['comment_id']],
      submit: [
        '资源评论浮窗_发送评论',
        ['comment_submit'],
        ['has_value', 'has_attachment'],
      ],
      cancel: ['资源评论浮窗_取消编辑', ['comment_cancel'], []],
      edit: ['资源评论浮窗_编辑评论', ['comment_edit'], ['comment_id']],
      save: [
        '资源评论浮窗_保存评论修改',
        ['comment_save'],
        ['comment_id', 'has_value'],
      ],
      delete: ['资源评论浮窗_删除评论', ['comment_delete'], ['comment_id']],
      copy: ['资源评论浮窗_复制评论链接', ['comment_copy'], ['comment_id']],
      locate: ['资源评论浮窗_定位到评论', ['comment_navigate'], ['comment_id']],
      preview_image: ['资源评论浮窗_预览评论图片', ['comment_image'], []],
      remove_image: [
        '资源评论浮窗_移除待发送图片',
        ['comment_image_remove'],
        [],
      ],
      mention: ['资源评论浮窗_选择提及成员', ['comment_mention'], []],
      toggle_thread: [
        '资源评论浮窗_展开或折叠评论串',
        ['comment_thread'],
        ['comment_id'],
      ],
      next_thread: [
        '资源评论浮窗_下一条评论串',
        ['thread_next'],
        ['comment_id'],
      ],
      previous_thread: [
        '资源评论浮窗_上一条评论串',
        ['thread_previous'],
        ['comment_id'],
      ],
      resolve: ['资源评论浮窗_标为已解决', ['thread_resolve'], ['comment_id']],
      reopen: [
        '资源评论浮窗_重新打开评论串',
        ['thread_reopen'],
        ['comment_id'],
      ],
    },
  },
  resource_share_dialog: {
    name: '资源分享设置浮窗',
    params: ['resource_id'],
    buttons: {
      switch_tab: [
        '资源分享设置浮窗_切换分享或权限标签',
        ['share_tab', 'resource_tab_select'],
        ['tab'],
      ],
      select_type: [
        '资源分享设置浮窗_选择分享类型',
        ['share_type', 'resource_share_select'],
        ['share_type'],
      ],
      open_expiry: [
        '资源分享设置浮窗_打开有效期设置',
        ['share_expiry', 'resource_expire_open'],
        [],
      ],
      toggle_password: [
        '资源分享设置浮窗_启用或关闭分享密码',
        ['share_password_toggle'],
        [],
      ],
      toggle_link: [
        '资源分享设置浮窗_启用或关闭分享链接',
        ['share_link_toggle'],
        [],
      ],
      toggle_login: [
        '资源分享设置浮窗_切换需要登录',
        ['share_login_toggle'],
        [],
      ],
      toggle_scope: [
        '资源分享设置浮窗_切换可访问范围',
        ['share_scope_toggle'],
        [],
      ],
      select_sort: [
        '资源分享设置浮窗_选择排序方式',
        ['share_sort', 'share_sort_select'],
        [],
      ],
      copy_link: [
        '资源分享设置浮窗_复制公开分享链接',
        ['share_link_copy', 'resource_link_copy'],
        [],
      ],
      select_permission: [
        '资源分享设置浮窗_选择成员权限',
        ['permission_select', 'resource_permission_select'],
        ['role'],
      ],
      invite_member: [
        '资源分享设置浮窗_邀请成员',
        ['member_invite', 'resource_member_submit'],
        ['recipient_count', 'permission'],
      ],
      retry_members: [
        '资源分享设置浮窗_重试加载成员',
        ['member_retry', 'resource_member_retry'],
        [],
      ],
      retry: [
        '资源分享设置浮窗_重试加载分享配置',
        ['share_retry', 'resource_share_retry'],
        [],
      ],
    },
  },
  share_expiry_dialog: {
    name: '分享有效期弹窗',
    params: ['resource_id'],
    buttons: {
      select: [
        '分享有效期弹窗_选择有效期',
        ['share_expiry_pick', 'resource_expire_select'],
        [],
      ],
      save: [
        '分享有效期弹窗_保存有效期',
        ['share_expiry_save', 'resource_expire_save'],
        ['expiry_type', 'countdown_unit', 'countdown_value', 'expiry_date'],
      ],
    },
  },
  share_password_dialog: {
    name: '设置分享密码弹窗',
    params: ['resource_id'],
    buttons: {
      save: [
        '设置分享密码弹窗_保存密码',
        ['share_password_save', 'resource_password_save'],
        ['resource_id'],
      ],
    },
  },
  permission_demote_dialog: {
    name: '降低资源权限确认弹窗',
    params: ['resource_id', 'permission'],
    buttons: {},
  },
  permission_remove_dialog: {
    name: '移除资源访问权限确认弹窗',
    params: ['resource_id'],
    buttons: {},
  },
  permission_owner_required_dialog: {
    name: '资源所有者权限提示弹窗',
    params: ['resource_id'],
    buttons: {},
  },
  permission_grant_dialog: {
    name: '授予资源权限确认弹窗',
    params: ['resource_id'],
    buttons: {},
  },
  resource_version_restore_dialog: {
    name: '恢复资源历史版本确认弹窗',
    params: ['resource_id', 'revision_id'],
    buttons: {
      confirm: [
        '恢复资源历史版本确认弹窗_确认恢复版本',
        [
          'version_restore_confirm',
          'resource_version_confirm',
          'resource_history_confirm',
        ],
        ['resource_id'],
      ],
    },
  },
  referral_share_dialog: {
    name: '分享邀请弹窗',
    params: [],
    buttons: {
      copy_code: ['分享邀请弹窗_复制邀请码', ['invite_referral_code_copy'], []],
      copy_invitation: [
        '分享邀请弹窗_复制邀请链接',
        ['invite_referral_invitation_copy'],
        [],
      ],
    },
  },
  referral_credits_help_dialog: {
    name: '邀请奖励积分说明弹窗',
    params: ['amount'],
    buttons: {
      close: [
        '邀请奖励积分说明弹窗_关闭',
        ['credits_help_close', 'invite_referral_help_close'],
        [],
      ],
    },
  },
  referral_phone_binding_dialog: {
    name: '邀请活动手机绑定弹窗',
    params: [],
    buttons: {
      select_country: [
        '邀请活动手机绑定弹窗_选择国家或地区',
        ['country_select', 'invite_referral_country_open'],
        [],
      ],
      send_code: [
        '邀请活动手机绑定弹窗_获取手机验证码',
        ['phone_code', 'invite_referral_phone_submit'],
        ['method', 'step'],
      ],
      resend_code: [
        '邀请活动手机绑定弹窗_重新获取手机验证码',
        ['phone_retry', 'invite_referral_phone_retry'],
        ['method', 'step'],
      ],
      confirm: [
        '邀请活动手机绑定弹窗_确认绑定',
        ['phone_confirm', 'invite_referral_phone_confirm'],
        ['method', 'step'],
      ],
      close: [
        '邀请活动手机绑定弹窗_关闭',
        ['phone_close', 'invite_referral_phone_close'],
        [],
      ],
    },
  },
  referral_task_phone_dialog: {
    name: '邀请任务验证手机号弹窗',
    params: [],
    buttons: {
      select_country: [
        '邀请任务验证手机号弹窗_选择国家或地区',
        ['settings_country_open', 'sidebar_settings_country_open_button'],
        [],
      ],
      submit: [
        '邀请任务验证手机号弹窗_提交手机号验证',
        ['settings_phone_submit', 'sidebar_settings_phone_submit_button'],
        ['method', 'step'],
      ],
    },
  },
  profile_username_dialog: {
    name: '修改用户名弹窗',
    params: [],
    buttons: {
      cancel: [
        '修改用户名弹窗_取消',
        ['settings_username_cancel', 'sidebar_settings_username_cancel_button'],
        [],
      ],
      save: [
        '修改用户名弹窗_保存用户名',
        ['settings_username_save', 'sidebar_settings_username_save_button'],
        ['has_value'],
      ],
    },
  },
  profile_password_dialog: {
    name: '修改密码弹窗',
    params: [],
    buttons: {
      toggle_visibility: [
        '修改密码弹窗_显示或隐藏密码',
        ['settings_password_toggle', 'sidebar_settings_password_toggle_button'],
        [],
      ],
      cancel: [
        '修改密码弹窗_取消',
        ['settings_password_cancel', 'sidebar_settings_password_cancel_button'],
        [],
      ],
      save: [
        '修改密码弹窗_保存密码',
        ['settings_password_save', 'sidebar_settings_password_save_button'],
        ['method'],
      ],
    },
  },
  profile_email_dialog: {
    name: '绑定或更改邮箱弹窗',
    params: [],
    buttons: {
      clear: [
        '绑定或更改邮箱弹窗_清除邮箱',
        ['settings_email_remove', 'sidebar_settings_email_remove_button'],
        [],
      ],
      submit: [
        '绑定或更改邮箱弹窗_提交邮箱验证',
        ['settings_email_submit', 'sidebar_settings_email_submit_button'],
        ['method', 'step'],
      ],
      supported_email: [
        '绑定或更改邮箱弹窗_查看支持的邮箱',
        ['sidebar_supported_email', 'sidebar_supported_email_button'],
        [],
      ],
    },
  },
  profile_phone_dialog: {
    name: '绑定或更改手机号弹窗',
    params: [],
    buttons: {
      select_country: [
        '绑定或更改手机号弹窗_选择国家或地区',
        ['settings_country_open', 'sidebar_settings_country_open_button'],
        [],
      ],
      submit: [
        '绑定或更改手机号弹窗_提交手机号验证',
        ['settings_phone_submit', 'sidebar_settings_phone_submit_button'],
        ['method', 'step'],
      ],
    },
  },
  profile_wechat_bind_dialog: {
    name: '微信扫码绑定账号弹窗',
    params: [],
    buttons: {
      back: ['微信扫码绑定账号弹窗_返回', ['scan_back'], []],
    },
  },
  profile_unbind_dialog: {
    name: '解除第三方账号绑定确认弹窗',
    params: ['provider'],
    buttons: {
      cancel: [
        '解除第三方账号绑定确认弹窗_取消',
        ['settings_binding_cancel', 'sidebar_settings_binding_cancel_button'],
        ['surface'],
      ],
      confirm: [
        '解除第三方账号绑定确认弹窗_确认',
        ['settings_binding_confirm', 'sidebar_settings_binding_confirm_button'],
        ['surface'],
      ],
    },
  },
  account_delete_dialog: { name: '注销账号确认弹窗', params: [], buttons: {} },
  workspace_rename_dialog: {
    name: '修改空间名称弹窗',
    params: ['namespace_id'],
    buttons: {
      cancel: [
        '修改空间名称弹窗_取消',
        [
          'settings_namespace_cancel',
          'sidebar_settings_namespace_cancel_button',
        ],
        [],
      ],
      save: [
        '修改空间名称弹窗_保存空间名称',
        ['settings_namespace_save', 'sidebar_settings_namespace_save_button'],
        ['has_value'],
      ],
    },
  },
  workspace_leave_dialog: {
    name: '退出空间确认弹窗',
    params: ['namespace_id'],
    buttons: {
      cancel: [
        '退出空间确认弹窗_取消',
        [
          'settings_namespace_cancel',
          'sidebar_settings_namespace_cancel_button',
        ],
        [],
      ],
      confirm: [
        '退出空间确认弹窗_确认',
        [
          'settings_namespace_confirm',
          'sidebar_settings_namespace_confirm_button',
        ],
        [],
      ],
    },
  },
  workspace_delete_dialog: {
    name: '删除空间确认弹窗',
    params: ['namespace_id'],
    buttons: {
      cancel: [
        '删除空间确认弹窗_取消',
        [
          'settings_namespace_cancel',
          'sidebar_settings_namespace_cancel_button',
        ],
        [],
      ],
      confirm: [
        '删除空间确认弹窗_确认',
        [
          'settings_namespace_confirm',
          'sidebar_settings_namespace_confirm_button',
        ],
        [],
      ],
    },
  },
  api_key_create_dialog: {
    name: '创建 API 密钥弹窗',
    params: [],
    buttons: {
      select_permission: [
        '创建 API 密钥弹窗_选择权限',
        ['settings_api_key_select', 'sidebar_settings_api_key_select_button'],
        [],
      ],
      cancel: [
        '创建 API 密钥弹窗_取消',
        ['settings_api_key_cancel', 'sidebar_settings_api_key_cancel_button'],
        [],
      ],
      create: [
        '创建 API 密钥弹窗_创建密钥',
        ['settings_api_key_create', 'sidebar_settings_api_key_create_button'],
        ['resource_scope', 'permission_count'],
      ],
    },
  },
  api_key_edit_dialog: {
    name: '编辑 API 密钥弹窗',
    params: [],
    buttons: {
      select_permission: [
        '编辑 API 密钥弹窗_选择权限',
        ['settings_api_key_select', 'sidebar_settings_api_key_select_button'],
        [],
      ],
      cancel: [
        '编辑 API 密钥弹窗_取消',
        ['settings_api_key_cancel', 'sidebar_settings_api_key_cancel_button'],
        [],
      ],
      save: [
        '编辑 API 密钥弹窗_保存密钥',
        ['settings_api_key_save', 'sidebar_settings_api_key_save_button'],
        ['resource_scope', 'permission_count'],
      ],
    },
  },
  api_key_delete_dialog: {
    name: '删除 API 密钥确认弹窗',
    params: [],
    buttons: {
      cancel: [
        '删除 API 密钥确认弹窗_取消',
        ['settings_api_key_cancel', 'sidebar_settings_api_key_cancel_button'],
        [],
      ],
      confirm: [
        '删除 API 密钥确认弹窗_确认删除',
        ['settings_api_key_confirm', 'sidebar_settings_api_key_confirm_button'],
        [],
      ],
    },
  },
  billing_rules_dialog: {
    name: '计费规则说明弹窗',
    params: [],
    buttons: { confirm: ['计费规则说明弹窗_知道了', [], []] },
  },
  group_invitation_create_dialog: {
    name: '新建成员组邀请链接弹窗',
    params: [],
    buttons: {
      submit: [
        '新建成员组邀请链接弹窗_创建邀请链接',
        ['settings_invitation_submit'],
        ['group_id'],
      ],
    },
  },
  auto_renewal_cancel_dialog: {
    name: '取消自动续费确认弹窗',
    params: [],
    buttons: {
      cancel: [
        '取消自动续费确认弹窗_返回',
        ['settings_renewal_cancel', 'sidebar_settings_renewal_cancel_button'],
        [],
      ],
      confirm: [
        '取消自动续费确认弹窗_确认取消续费',
        ['settings_renewal_confirm', 'sidebar_settings_renewal_confirm_button'],
        [],
      ],
    },
  },
  member_profile_edit_dialog: {
    name: '编辑成员昵称与备注浮窗',
    params: ['member_id'],
    buttons: {
      save: [
        '编辑成员昵称与备注浮窗_保存成员信息',
        ['settings_member_save', 'sidebar_settings_member_save_button'],
        ['field_name', 'has_value'],
      ],
    },
  },
  ownership_transfer_dialog: {
    name: '转让空间所有权确认弹窗',
    params: ['member_id'],
    buttons: {
      cancel: [
        '转让空间所有权确认弹窗_取消',
        [
          'settings_ownership_cancel',
          'sidebar_settings_ownership_cancel_button',
        ],
        [],
      ],
      confirm: [
        '转让空间所有权确认弹窗_确认转让',
        [
          'settings_ownership_confirm',
          'sidebar_settings_ownership_confirm_button',
        ],
        [],
      ],
    },
  },
  last_owner_dialog: {
    name: '保留空间所有者提示弹窗',
    params: [],
    buttons: {
      acknowledge: [
        '保留空间所有者提示弹窗_知道了',
        ['settings_member_confirm', 'sidebar_settings_member_confirm_button'],
        ['surface'],
      ],
    },
  },
  member_remove_dialog: {
    name: '移除空间成员确认弹窗',
    params: ['member_id'],
    buttons: {
      cancel: [
        '移除空间成员确认弹窗_取消',
        ['settings_member_cancel', 'sidebar_settings_member_cancel_button'],
        ['surface'],
      ],
      confirm: [
        '移除空间成员确认弹窗_确认移除',
        ['settings_member_confirm', 'sidebar_settings_member_confirm_button'],
        ['surface'],
      ],
    },
  },
  member_group_form_dialog: {
    name: '成员组编辑弹窗',
    params: ['mode', 'group_id'],
    buttons: {
      save: [
        '成员组编辑弹窗_保存成员组',
        ['settings_group_submit', 'sidebar_settings_group_submit_button'],
        ['mode', 'has_value'],
      ],
    },
  },
  member_group_delete_dialog: {
    name: '删除成员组确认弹窗',
    params: ['group_id'],
    buttons: {
      cancel: [
        '删除成员组确认弹窗_取消',
        ['settings_group_cancel', 'sidebar_settings_group_cancel_button'],
        [],
      ],
      confirm: [
        '删除成员组确认弹窗_确认删除',
        ['settings_group_confirm', 'sidebar_settings_group_confirm_button'],
        [],
      ],
    },
  },
  member_group_add_people_dialog: {
    name: '成员组添加成员浮窗',
    params: ['group_id'],
    buttons: {
      remove: [
        '成员组添加成员浮窗_移除选中项',
        ['settings_member_remove', 'sidebar_settings_member_remove_button'],
        ['surface'],
      ],
      clear: [
        '成员组添加成员浮窗_清除选中项',
        ['settings_member_delete', 'sidebar_settings_member_delete_button'],
        [],
      ],
      select: [
        '成员组添加成员浮窗_选择成员',
        ['settings_member_select', 'sidebar_settings_member_select_button'],
        ['surface'],
      ],
      submit: [
        '成员组添加成员浮窗_添加成员',
        ['settings_member_create', 'sidebar_settings_member_create_button'],
        ['surface', 'member_count', 'invite_count'],
      ],
    },
  },
  member_group_remove_person_dialog: {
    name: '移除组成员确认弹窗',
    params: ['group_id', 'member_id'],
    buttons: {
      cancel: [
        '移除组成员确认弹窗_取消',
        ['settings_member_cancel', 'sidebar_settings_member_cancel_button'],
        ['surface'],
      ],
      confirm: [
        '移除组成员确认弹窗_确认移除',
        ['settings_member_confirm', 'sidebar_settings_member_confirm_button'],
        ['surface'],
      ],
    },
  },
  task_cancel_dialog: {
    name: '取消任务确认弹窗',
    params: ['task_id'],
    buttons: {
      cancel: [
        '取消任务确认弹窗_取消',
        ['settings_task_close', 'sidebar_settings_task_close_button'],
        [],
      ],
      confirm: [
        '取消任务确认弹窗_确认取消任务',
        ['settings_task_confirm', 'sidebar_settings_task_confirm_button'],
        [],
      ],
    },
  },
  app_binding_confirm_dialog: {
    name: '应用解绑或取消绑定确认弹窗',
    params: ['app_id', 'mode'],
    buttons: {
      cancel: [
        '应用解绑或取消绑定确认弹窗_取消',
        ['settings_binding_cancel', 'sidebar_settings_binding_cancel_button'],
        ['surface'],
      ],
      confirm: [
        '应用解绑或取消绑定确认弹窗_确认',
        ['settings_binding_confirm', 'sidebar_settings_binding_confirm_button'],
        ['surface'],
      ],
    },
  },
  runtime_device_rename_dialog: {
    name: '本地设备重命名浮窗',
    params: ['device_id'],
    buttons: {
      save: [
        '本地设备重命名浮窗_保存设备名称',
        [
          'local_runtime_device_save',
          'sidebar_local_runtime_device_save_button',
        ],
        ['has_value'],
      ],
    },
  },
  runtime_device_remove_dialog: {
    name: '移除本地设备确认弹窗',
    params: ['device_id'],
    buttons: {
      cancel: [
        '移除本地设备确认弹窗_取消',
        [
          'local_runtime_device_cancel',
          'sidebar_local_runtime_device_cancel_button',
        ],
        [],
      ],
      confirm: [
        '移除本地设备确认弹窗_确认移除',
        [
          'local_runtime_device_confirm',
          'sidebar_local_runtime_device_confirm_button',
        ],
        [],
      ],
    },
  },
  runtime_execution_detail_dialog: {
    name: '本地执行详情弹窗',
    params: ['execution_id'],
    buttons: {
      toggle: [
        '本地执行详情弹窗_展开或折叠执行信息',
        [
          'local_runtime_execution_toggle',
          'sidebar_local_runtime_execution_toggle_button',
        ],
        [],
      ],
      cancel: [
        '本地执行详情弹窗_取消操作',
        [
          'local_runtime_execution_cancel',
          'sidebar_local_runtime_execution_cancel_button',
        ],
        [],
      ],
      confirm: [
        '本地执行详情弹窗_确认操作',
        [
          'local_runtime_execution_confirm',
          'sidebar_local_runtime_execution_confirm_button',
        ],
        [],
      ],
      cancel_run: [
        '本地执行详情弹窗_取消执行',
        ['local_runtime_run_cancel', 'sidebar_local_runtime_run_cancel_button'],
        [],
      ],
    },
  },
  app_bind_code_dialog: {
    name: '应用绑定码弹窗',
    params: ['app_id', 'entry'],
    buttons: {
      copy_code: [
        '应用绑定码弹窗_复制绑定码',
        ['settings_binding_copy', 'sidebar_settings_binding_copy_button'],
        [],
      ],
    },
  },
  app_bind_qr_dialog: {
    name: '应用扫码绑定弹窗',
    params: ['app_id', 'entry'],
    buttons: {},
  },
  app_already_bound_dialog: {
    name: '应用已绑定详情弹窗',
    params: ['app_id', 'entry'],
    buttons: {},
  },
  resource_history_overlay_dialog: {
    name: '资源版本历史浮窗',
    params: ['resource_id'],
    buttons: {
      select_version: [
        '资源版本历史浮窗_选择历史版本',
        ['version_select'],
        ['resource_id'],
      ],
      retry: ['资源版本历史浮窗_重新加载版本列表', ['version_retry'], []],
    },
  },
  editor_link_edit_dialog: {
    name: '编辑正文链接浮窗',
    params: [],
    buttons: {},
  },
};
