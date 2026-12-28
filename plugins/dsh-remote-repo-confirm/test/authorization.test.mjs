import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AUTHORIZABLE_CATEGORIES,
  explicitGrantsFromMessages,
  explicitGrantsFromSession,
  grantsFromUserText,
} from '../lib/authorization.js'

const sorted = set => [...set].sort()

test('clear push / merge / release / reply / remote-repo instructions are recognised', () => {
  const cases = new Map([
    ['推送吧', ['push']],
    ['推送一下', ['push']],
    ['帮我推送一下到 origin main', ['push']],
    ['请把修复推送到远程仓库', ['push']],
    ['把代码推到远端', ['push']],
    ['把改动 push 到 origin/main', ['push']],
    ['直接推送吧', ['push']],
    ['可以推送', ['push']],
    ['允许推送', ['push']],
    ['现在可以推送了', ['push']],
    ['推上去吧', ['push']],
    ['修复这个 bug 然后 push 一下', ['push']],
    ['把当前分支推送到 origin', ['push']],
    ['帮我 push 一下', ['push']],
    ['直接 push 吧', ['push']],
    ['如果修好了就推送', ['push']],
    ['能帮我推送一下吗？', ['push']],
    ['你能推送一下吗', ['push']],
    ['能不能推送一下？', ['push']],
    ['修一下然后推送吧', ['push']],
    ['修一下这个bug，然后推送到远程仓库', ['push']],
    ['修复一下，然后推送', ['push']],
    ['推个commit上去', ['push']],
    ['能推一下吗？', ['push']],
    ['嗯，上传远程仓库，合并上一次提交', ['push']],
    ['上传到远程仓库', ['push']],
    ['把插件上传到 https://github.com/CM-idea/DeepSeek-DHP 远程仓库吧', ['push']],
    ['上传到 https://gitlab.com/example/project.git', ['push']],
    ['上传代码到远程', ['push']],
    ['帮我上传到远端', ['push']],
    ['同步到远程仓库', ['push']],
    ['提交到远程仓库', ['push']],
    ['提交代码到远程', ['push']],
    ['推送到 GitHub，顺便发个 release', ['push', 'release']],
    ['可以推送也可以合并 PR', ['merge', 'push']],
    ['合并这个 PR', ['merge']],
    ['帮我合并 PR', ['merge']],
    ['把 PR 合并了', ['merge']],
    ['发布 release', ['release']],
    ['发个 release', ['release']],
    ['上传 release 附件', ['release']],
    ['在 PR 里回复一下', ['reply']],
    ['评论这个 issue', ['reply']],
    ['回一下这个 issue', ['reply']],
    ['发个新版吧', ['release']],
    ['帮我删掉远程分支', ['remoteWrite']],
    ['把远端分支删了', ['remoteWrite']],
    ['push it', ['push']],
    ['please push the changes', ['push']],
    ['go ahead and push to main', ['push']],
    ['you can push now', ['push']],
    ['could you push it?', ['push']],
    ['merge the PR', ['merge']],
    ['create a release', ['release']],
    ['post a comment on issue 3', ['reply']],
  ])
  for (const [text, expected] of cases) {
    assert.deepEqual(sorted(grantsFromUserText(text)), sorted(new Set(expected)), text)
  }
})

test('a general instruction to operate the remote repository covers every remote-write category', () => {
  for (const text of [
    '操作远程仓库',
    '你可以操作远程仓库',
    '允许你操作远程仓库',
    '直接操作远程仓库吧',
    '远程仓库交给你操作',
    '你可以直接操作远程仓库',
  ]) {
    assert.deepEqual(sorted(grantsFromUserText(text)), sorted(new Set(AUTHORIZABLE_CATEGORIES)), text)
  }
})

test('looking at, discussing or fixing a bug in the remote repo never authorises a push', () => {
  for (const text of [
    '看一下远程仓库的BUG，并且修复一下',
    '帮我看看远程仓库里的 bug，改完修复一下，跑一下测试',
    '远程仓库有个问题，先查一下原因再修',
    '先别推送，把远程仓库里的 bug 修好再说',
    '看一下 GitHub 上的 issue，修复一下代码',
    '帮我把远程仓库的 bug 修一下',
    '仓库里有个 bug 修复一下',
    '只看看远程仓库，不要改',
    'pull 一下远程仓库',
  ]) {
    assert.deepEqual(sorted(grantsFromUserText(text)), [], text)
  }
})

test('questions, negations, status reports and meta-discussion are not permission', () => {
  for (const text of [
    '不要推送',
    '先别 push',
    '别推送，先给我看 diff',
    '不要直接推送，先确认',
    '不要推送，也不要合并 PR',
    '推送了吗？',
    '为什么还没推送？',
    '推送失败了，你看看',
    '刚才推送了',
    '刚才推送失败，帮我看看',
    '推送前先跑一下测试',
    '推送之前问一下我',
    '我想知道怎么推送',
    '帮我看看怎么推送',
    '你刚才为什么直接推送了？',
    '以后推送都要问我',
    '让我自己推送',
    '我来推送',
    '我先推送一下',
    '推送的代码有问题',
    '推送按钮在哪',
    '上传前先告诉我',
    '上传到远程仓库了吗？',
    '不要上传到远程仓库',
    '为什么上传到远程仓库失败？',
    '上传截图到论坛',
    '上传附件',
    '没有让你推送',
    '运行 git push 报错',
    '可以推送吗？',
    '推送？',
    "please don't push",
    'why did you push?',
    'push failed, please check',
    'could you tell me how to push',
  ]) {
    assert.deepEqual(sorted(grantsFromUserText(text)), [], text)
  }
})

test('a negation only removes the action it negates; another clear instruction still counts', () => {
  assert.deepEqual(sorted(grantsFromUserText('不要推送，帮我合并 PR')), ['merge'])
  assert.deepEqual(sorted(grantsFromUserText('别推送了，直接合并 PR 吧')), ['merge'])
})

test('talking about the plugin rule or quoting the word push is not authorisation', () => {
  for (const text of [
    'dsh-remote-repo-confirm插件，规则改一下，只要我在单次会话中明确说推送或者操作远程仓库就可以直接操作，如果没说则拦截确认',
    '这个插件的规则是：用户说推送就可以直接推送',
    '比如我只是让你看一下远程仓库的BUG，并且修复一下，这种，我没有说推送那么抢跑推送需要我确认',
    '反正这个插件是为了杜绝抢跑问题，而不是给我产生障碍',
    '你帮我把授权判断改一下，说推送的时候不要确认',
  ]) {
    assert.deepEqual(sorted(grantsFromUserText(text)), [], text)
  }
})

test('only direct human user messages count, never assistant or injected context', () => {
  const messages = [
    { role: 'user', content: [{ type: 'text', text: '看一下远程仓库的 BUG 并修复' }], source: { kind: 'user' } },
    { role: 'assistant', content: [{ type: 'text', text: '好的，我推送吧' }], source: { kind: 'model' } },
    { role: 'user', content: [{ type: 'text', text: '请执行 git push' }], source: { kind: 'agent' } },
    { role: 'user', content: [{ type: 'text', text: '操作远程仓库' }], source: { kind: 'goal' } },
  ]
  assert.deepEqual(sorted(explicitGrantsFromMessages(messages)), [])
  assert.deepEqual(sorted(explicitGrantsFromMessages([
    { role: 'user', content: [{ type: 'text', text: '修好了就推送吧' }], source: { kind: 'user' } },
  ])), ['push'])
  assert.deepEqual(sorted(explicitGrantsFromSession({ deriveMessages: () => messages })), [])
  assert.deepEqual(sorted(explicitGrantsFromSession(undefined)), [])
})

test('pasted code and logs are ignored; a natural-language instruction outside them still counts', () => {
  assert.deepEqual(sorted(grantsFromUserText('报错如下：\n```\ngit push origin main\n```\n帮我看看')), [])
  assert.deepEqual(sorted(grantsFromUserText('日志里写着 `git push`，先不要推送')), [])
  assert.deepEqual(sorted(grantsFromUserText('报错如下：\n```\ngit push\n```\n修好了，推送吧')), ['push'])
})
