/**
 * Read the human's own words in this session and decide whether they already
 * explicitly authorised a remote-repository write.
 *
 * This is intentionally about *authorisation*, not about remote-repository
 * vocabulary. "Look at the bug in the remote repo and fix it" is a request to
 * investigate and repair local code; it is NOT permission to push. Only a
 * direct human message (never an assistant message or an injected notice)
 * with a clear instruction or permission to push / merge / publish / operate
 * on the remote repository counts. Anything ambiguous falls back to the
 * confirmation prompt, so the human still gets the final say.
 *
 * Pure module: no Cordis, filesystem, network, or model calls.
 */

/** Findings that can be authorised by something the user said. guardOff is never included. */
export const AUTHORIZABLE_CATEGORIES = [
  'push',
  'merge',
  'reply',
  'release',
  'api',
  'remoteWrite',
  'remoteConfig',
  'httpWrite',
  'browserUi',
]

const AUTHORIZABLE = new Set(AUTHORIZABLE_CATEGORIES)

/** Drop fenced and inline code: a pasted command or log is not an instruction. */
function stripCode(text) {
  return text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\r\n]*`/g, ' ')
}

function textOfContent(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block && block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n')
}

function sentencesOf(text) {
  return stripCode(text)
    .split(/(?<=[。！？!?；;])|\r?\n+/)
    .map(s => s.trim())
    .filter(Boolean)
}

function clausesOf(sentence) {
  return sentence
    .replace(/[。！？!?；;]+$/g, '')
    .split(/[，,]/)
    .map(c => c.trim())
    .filter(Boolean)
}

const REMOTE_TARGET = '(?:'
  + '(?:https?:\\/\\/)?(?:[a-z0-9-]+\\.)*(?:github|gitlab|gitee|bitbucket|codeberg)\\.[a-z]{2,}(?::\\d+)?(?:\\/[^\\s，。；;!?！？]*)?'
  + '|远程|远端|origin|main|master|主分支|github|gitlab|gitee|bitbucket|codeberg|服务器|仓库|repo)'
const PUSH_ACTION = new RegExp(
  '(?:推送|推上去|推到\\s*' + REMOTE_TARGET
  + '|推一下(?:代码|改动|修改|提交|分支)?|推下(?:代码|改动|修改|提交|分支)?'
  + '|推个(?:分支|提交|commit|代码|改动|版本|release|tag|标签)|推代码'
  + '|推(?:改动|修改|提交|分支|tag|标签)(?:上去|一下|到)|推吧'
  + '|上传(?:一下|下)?\\s*(?:代码|改动|修改|提交|分支|文件|插件)?\\s*(?:到|至|上)?\\s*' + REMOTE_TARGET
  + '|传上去|传到\\s*' + REMOTE_TARGET
  + '|同步(?:一下)?\\s*(?:代码|改动|修改|提交|分支|本地)?\\s*(?:到|至)?\\s*' + REMOTE_TARGET
  + '|提交(?:一下|下)?\\s*(?:代码|改动|修改|提交|分支)?\\s*(?:到|至|上)\\s*' + REMOTE_TARGET
  + '|(?<![A-Za-z])push(?![A-Za-z]))',
  'i',
)

const MERGE_WORD = /(?:合并|合入|(?<![A-Za-z])merge(?![A-Za-z]))/i
const PULL_REQUEST_WORD = /(?:PR|MR|pull\s*request|merge\s*request|合并请求|拉取请求)/i

const RELEASE_ACTION = /(?:发布|发)(?:一下|下|个|一个|新)?\s*(?:release|发行版|新版本|新版|版本)|发版|出(?:个)?(?:新)?版本?|(?:上传|更新|修改|删除|删掉|编辑)(?:一下|下|个|一个)?\s*(?:release|发行版|新版本|新版|版本)|(?:release|发行版)\s*(?:发布|上传|创建|更新|修改|删除|删|发)|(?<![A-Za-z])(?:create|publish|cut|ship|upload|post|update|edit|delete|release)\s+(?:a\s+|an\s+|the\s+|new\s+)*(?:release|version|v?\d+(?:\.\d+)+)(?![A-Za-z])/i

const REPLY_WORD = /(?:评论|留言|回复|回帖|回一下|回个|审核|评审|审批|(?<![A-Za-z])(?:comment|reply|review|approve)(?![A-Za-z]))/i
const REPLY_TARGET = /(?:issue|PR|MR|pull\s*request|merge\s*request|工单|#\d+|这个帖子|这条)/i

const REMOTE_OBJECT = /(?:(?:远程|远端)(?:的)?(?:仓库|代码库|repo)|(?:github|gitlab|gitee|bitbucket|codeberg)(?:上|里|里面)?(?:的)?(?:仓库|代码库|repo))/i
const REMOTE_WRITE_VERB = /(?:操作|修改|改动|更新|写入|写|处理|动|管理|维护)/i

const REMOTE_WRITE_ACTION = /(?:删除|删掉|删|移除|清理|重命名|改名|保护|取消保护|设为默认|设为保护|设成默认|设成保护)\s*(?:一下|下)?\s*(?:远程|远端)(?:的)?(?:分支|标签|tag)|(?:远程|远端)(?:的)?(?:分支|标签|tag)\s*(?:删|删除|移除|清理|改名|重命名|保护)/i

const REMOTE_CONFIG_ACTION = /(?:修改|更改|改掉|改|设置|设为|设成|换|更换|更新|删除|清掉|清除)\s*(?:一下|下)?\s*(?:远程|远端)(?:仓库)?(?:的)?(?:地址|网址|url)|(?:修改|更改|设置|设为|设成|换|更换|更新|删除|清掉|清除)\s*(?:一下|下)?\s*(?:remote|origin)\s+(?:url|address)|(?:远程|远端)(?:仓库)?(?:的)?(?:地址|网址|url)\s*(?:改|设|换|更新|删)/i

const EN_REMOTE_OBJECT = /(?:(?:remote|upstream)\s+(?:git\s+)?(?:repo(?:sitory)?)|(?:remote|upstream)\s+repository)/i
const EN_REMOTE_WRITE = /(?<![A-Za-z])(?:operate\s+on|modify|change|write\s+to|update|manage)\s+(?:the\s+|our\s+|this\s+)?(?:remote|upstream)\s+(?:git\s+)?(?:repo(?:sitory)?)\b/i
const EN_BRANCH_WRITE = /(?<![A-Za-z])(?:delete|remove|rename|protect|unprotect)\s+(?:the\s+|a\s+|that\s+)?(?:remote|upstream)\s+(?:branch|tag)\b/i

/**
 * Parse one clause into the remote-write categories it explicitly names.
 * "Fix the bug in the remote repo" names none of these actions.
 */
function actionsInClause(clause) {
  const actions = new Set()
  if (PUSH_ACTION.test(clause)) actions.add('push')
  if (MERGE_WORD.test(clause) && PULL_REQUEST_WORD.test(clause)) actions.add('merge')
  if (RELEASE_ACTION.test(clause)) actions.add('release')
  if (REPLY_WORD.test(clause) && REPLY_TARGET.test(clause)) actions.add('reply')
  if (REMOTE_WRITE_ACTION.test(clause) || EN_BRANCH_WRITE.test(clause)) actions.add('remoteWrite')
  if (REMOTE_CONFIG_ACTION.test(clause)) actions.add('remoteConfig')

  // A direct statement about operating / changing the remote repository itself
  // is a general authorisation for any remote-write category.
  const direct =
    new RegExp(`${REMOTE_WRITE_VERB.source}\\s*(?:一下|下|这个|那个|该|整个)?\\s*${REMOTE_OBJECT.source}`, 'i').test(clause) ||
    new RegExp(`${REMOTE_OBJECT.source}\\s*(?:就|都)?\\s*(?:可以|允许|准许|随便|尽管|直接|交给你|交由你|让你|由你)\\s*(?:随便|尽管|直接)?\\s*(?:操作|修改|改动|更新|写入|写|处理|动|管理|维护)`, 'i').test(clause) ||
    new RegExp(`${REMOTE_OBJECT.source}\\s*(?:就|都)?\\s*(?:交给你|交由你|给)了?`, 'i').test(clause) ||
    EN_REMOTE_WRITE.test(clause) || EN_REMOTE_OBJECT.test(clause) && /(?<![A-Za-z])(?:operate|modify|change|write|update|manage)(?![A-Za-z])/i.test(clause)
  if (direct) for (const category of AUTHORIZABLE_CATEGORIES) actions.add(category)
  return actions
}

const ZH_QUESTION_WORD = /(?:为什么|为啥|怎么|怎样|如何|是否|是不是|有没有|要不要|何时|什么时候|多久|哪里|哪个|哪些|谁|多少|什么|啥)/
const ZH_QUESTION_END = /(?:吗|么|呢)\s*[。.!！~～]*$/
const EN_WH_START = /^(?:why|how|when|where|what|which|who|whom|whose)\b/i

// Talking *about* pushing is not permission to push: "before pushing, run the
// tests", "why did the push fail", "where is the push button", "the pushed
// code has a bug". These are mentions, requests for information, or reports.
const ZH_MENTION_ONLY = [
  /(?:推送|推上去|合并|发布|上传|回复|评论|操作|修改|写入|改动|更新)(?:之)?前/,
  /(?:推送|推上去|合并|发布|上传|回复|评论|操作|修改|写入|改动|更新)(?:的时候|时)(?![候间])/,
  /(?:推送|推上去|合并|发布|上传|回复|评论|操作|修改|写入|改动|更新)(?:按钮|开关|入口|选项|方式|方法|步骤|流程|教程|文档)/,
  /(?:推送|推上去|合并|发布|上传|回复|评论|操作|修改|写入|改动|更新)的(?:代码|东西|内容|版本|记录|结果|流程|功能|方式|方法|步骤|通知|日志|分支|提交)/,
  /(?:推送|推上去|合并|发布|上传|回复|评论|操作|修改|写入|改动|更新)(?:失败|成功|报错|出错|错误|问题|结果|记录|通知|日志|完了|完了吗)/,
]
const EN_MENTION_ONLY = /\b(?:push|merge|release|upload|comment|review|reply|operate|modify|update)\s+(?:failed|failure|error|errored|succeeded|success|issue|problem|button|is broken|didn'?t work|doesn'?t work|not working)\b/i

const ZH_POLITE = /(?:帮我|帮忙|帮一下|请你|请帮|麻烦你?|劳驾|替我|拜托|求求你|能不能帮我|可不可以帮我|能否帮我)/i
const EN_POLITE = /\b(?:please|pls|plz|can you|could you|would you|will you)\b/i

const ZH_INFO_GUARD = /(?:看看|看一下|看下|检查|查一下|查查|查|告诉|告诉我|讲|解释|说明|教|指导|知道|了解|研究|分析|排查|判断|确认|问|讨论|学习|想知道).{0,40}(?:怎么|如何|为什么|为啥|是否|能不能|可不可以|要不要|哪里|哪个|多少|什么)/
const EN_INFO_GUARD = /\b(?:how|why|whether)\b/i

// Talking about the rule or about what some user might say is not the human
// instructing the assistant to write to a remote repository.
const META_DISCUSSION = /(?:规则|逻辑|功能|行为|授权判断|识别|匹配|触发|测试用例|单次会话|会话级|这个场景|举个例子|比如|例如|文档|readme)/i

const ZH_NEGATION = /(?:不要|不用|不必|不需(?:要)?|不许|不准|禁止|严禁|切勿|勿|甭|无需|先不|暂不|暂时不|先别|暂时别|别再|不要再|没让|没叫|没让你|没叫你|没同意|没允许|没说要|别急|先不急|不急着|不着急|先不用|别忙着|不忙|不再)/
const EN_NEGATION = /\b(?:don'?t|do not|never|must not|mustn'?t|can'?t|cannot|should not|shouldn'?t|no need to|not yet|no push|not now)\b/i

const ZH_PAST_STATUS = /(?:已经|早已|刚才|刚刚|上次|昨天|之前|此前|早就|早都)\s*(?:把[^，。]{0,20})?(?:推送|推送了|推到|推送到|推上去|合并|发布|上传|回复|评论|操作|修改|写入|改动|更新)|(?:推送|推送到|推到|推上去|合并|发布|上传|回复|评论|操作|修改|写入|改动|更新)(?:过了|成功|失败|报错|出错|被拒|被拒绝|完毕)/
const SELF_ACTION = /^(?:我来|我去|我自己|我亲自|让我自己|我先来|我一会儿|我待会|我会|我准备|我想自己|俺来|俺去)(?:推送|推到|推送到|推上去|合并|发布|上传|回复|评论|操作|修改)|^(?:我|俺|自己)(?:先|会|要|准备|打算|想|一会儿|待会|回头|等会)?(?:推送|推到|推送到|推上去|合并|发布|上传|回复|评论|操作|修改)/

const ZH_CUES = /(?:请|请你|请帮|帮我|帮忙|帮一下|麻烦你?|劳驾|替我|给我|拜托|求求你|务必|一定|记得|必须|需要你|我要你|要你|准许|允许|授权|同意|批准|尽管|放心|随便|随意|直接|现在|马上|立刻|立即|尽快|赶紧|抓紧|开始|继续|你就|你去|你来|由你|交给你|交由你|能不能|可不可以|能否|可以|一下|顺便|然后|接着|随后|最后|并|并且|同时|吧|呗|啊|呀|嘛)/
const EN_CUES = /\b(?:please|pls|plz|go ahead|just|directly|feel free|you can|you may|you should|you are allowed|you have permission|you need to|you have to|i (?:want|need|would like) you to|i authori[sz]e you to|can you|could you|would you|will you|let'?s|ok(?:ay)? to|go for it|do it)\b/i

const DIRECT_START = /^(?:推送|推到|推送到|推上去|推一下|推下|推个|推吧|推代码|push(?![A-Za-z])|合并|合入|merge(?![A-Za-z])|发布|发版|发(?:个|一个)?\s*(?:release|发行版|版本)|上传|传上去|传到|同步(?:到|至)?|提交|回复|评论|留言|审核|评审|审批|操作|修改|改动|更新|写入|删(?:除|掉)?|重命名|创建|新建|(?<![A-Za-z])(?:push|merge|release|publish|create|upload|post|reply|comment|review|approve|update|edit|delete|remove|tag)(?![A-Za-z]))/i

const REQUEST_FORM_ZH = /^(?:你|您)?(?:能|能否|能不能|可不可以|可以)\s*(?:帮我|帮忙)?\s*(?:推送|推到|推送到|推上去|推一下|推下|推个|合并|发布|上传|回复|回一下|评论|操作|修改|写入|改动|更新)/

/** A tag-question after an imperative: "推送一下，可以吗？" */
const TAG_REQUEST = /[，,]\s*(?:好吗|行吗|可以吗|成吗|行不行|好不好)\s*[?？]?\s*$/

function hasZhNegation(clause) {
  // "能不能" / "可不可以" contain "不能" / "不可以" but are requests, not negations.
  const neutral = clause.replace(/能不能/g, '能请求').replace(/可不可以/g, '可请求')
  return ZH_NEGATION.test(neutral) || /^别(?:再|急着|忙着|直接|马上|先|给我|帮我|去)?/.test(clause)
}

function isInformational(sentence) {
  if (ZH_INFO_GUARD.test(sentence)) return true
  return EN_INFO_GUARD.test(sentence) && /\b(?:tell|know|explain|show|see|check|look|wonder|ask|understand|learn|teach|how to|why)\b/i.test(sentence)
}

function isQuestion(sentence) {
  if (/[?？]\s*["'”’)\]]*\s*$/.test(sentence)) return true
  if (ZH_QUESTION_END.test(sentence)) return true
  if (ZH_QUESTION_WORD.test(sentence)) return true
  if (EN_WH_START.test(sentence)) return true
  return false
}

function isPoliteRequest(sentence, clause) {
  const question = isQuestion(sentence)
  // A request for an explanation is not a request to perform the action.
  if (isInformational(sentence)) return false
  if (ZH_MENTION_ONLY.some(re => re.test(clause)) || EN_MENTION_ONLY.test(clause)) return false
  if (ZH_POLITE.test(clause)) return true
  if (EN_POLITE.test(clause)) return true
  if (TAG_REQUEST.test(sentence)) return true
  // "你能推送一下吗" / "能帮我推送吗" are requests to act. Bare "可以推送吗"
  // asks whether pushing is allowed; it is not itself permission.
  if (REQUEST_FORM_ZH.test(clause) && (/(?:帮我|帮忙)/.test(clause) || /(?:一下|下)/.test(clause))) return true
  return false
}

function looksDirective(sentence, clause) {
  if (hasZhNegation(clause) || EN_NEGATION.test(sentence)) return false
  if (ZH_MENTION_ONLY.some(re => re.test(clause)) || EN_MENTION_ONLY.test(clause)) return false
  if (SELF_ACTION.test(clause)) return false
  if (ZH_PAST_STATUS.test(clause)) return false
  if (isQuestion(sentence) && !isPoliteRequest(sentence, clause)) return false
  if (ZH_CUES.test(clause) || EN_CUES.test(clause)) return true
  if (DIRECT_START.test(clause)) return true
  if (/^(?:把|将)/.test(clause)) return true
  if (REQUEST_FORM_ZH.test(clause)) return true
  // "Fix it and then push" / "after fixing, push it" — a directive verb before a sequenced push.
  if (/(?:修好|修完|修复|改好|改完|搞定|弄好|做好|写完|做完|测试完|确认完|处理完).{0,24}(?:就|并|然后|再|顺便|直接)?\s*(?:推送|推到|推送到|推上去|push(?![A-Za-z])|合并|发布|上传)/i.test(clause)) return true
  return false
}

/**
 * Decide what one direct human message explicitly authorises.
 * Returns the matching authorisable categories.
 */
export function grantsFromUserText(text) {
  const granted = new Set()
  if (typeof text !== 'string' || !text.trim()) return granted
  for (const sentence of sentencesOf(text)) {
    if (META_DISCUSSION.test(sentence) || isInformational(sentence)) continue
    for (const clause of clausesOf(sentence)) {
      const actions = actionsInClause(clause)
      if (!actions.size) continue
      if (!looksDirective(sentence, clause)) continue
      for (const category of actions) granted.add(category)
    }
  }
  return granted
}

/**
 * Collect explicit authorisations from the current model-visible messages.
 * Only `role: 'user'` messages whose producer is the human (`source.kind === 'user'`)
 * count; assistant text, tool results and injected contexts are ignored.
 */
export function explicitGrantsFromMessages(messages) {
  const granted = new Set()
  if (!Array.isArray(messages)) return granted
  for (const message of messages) {
    if (!message || message.role !== 'user' || message.source?.kind !== 'user') continue
    for (const category of grantsFromUserText(textOfContent(message.content))) granted.add(category)
  }
  return granted
}

/** Read the session's current surface without trusting anything non-human. */
export function explicitGrantsFromSession(session) {
  try {
    if (!session || typeof session.deriveMessages !== 'function') return new Set()
    return explicitGrantsFromMessages(session.deriveMessages())
  } catch {
    return new Set()
  }
}

/** Whether an explicit grant covers one finding's category. */
export function coversCategory(grants, category) {
  if (!AUTHORIZABLE.has(category)) return false
  return grants.has(category)
}

/** Whether an explicit grant covers every finding. guardOff is never auto-allowed. */
export function coversFindings(grants, findings) {
  if (!findings.length) return false
  return findings.every(f => coversCategory(grants, f.category))
}
