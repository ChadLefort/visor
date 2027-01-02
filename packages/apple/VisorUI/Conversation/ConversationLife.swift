import SwiftUI
import VisorKit

struct ConversationReplies<Composer: View>: View {
  let model: ConversationModel
  @ViewBuilder let composer: Composer

  var body: some View {
    if let ticket = model.ticket, let starting = model.starting {
      StartingChatBar(model: model, ticket: ticket, starting: starting)
    } else if let question = model.question {
      QuestionPrompt(
        items: [
          .init(
            question: question.question,
            options: question.options.map { .init(label: $0.label, description: $0.description) },
            command: question.command)
        ],
        sending: model.answering == question.id
      ) { answers in
        let answer = answers.first

        model.answer(
          answer?.custom ?? answer?.selected.first.map { question.options[$0].label } ?? "", to: question.id)
      }
      .id(question.id)
    } else if let request = model.permission {
      PermissionPrompt(request: request, sending: model.answering == request.id) {
        model.answerPermission($0, to: request)
      }
      .id(request.id)
    } else {
      ChatVmBar(model: model).composerRises(.above)

      composer
    }
  }
}

extension WithdrawnMessage {
  func appended(to draft: String) -> String {
    [draft, content].filter { !$0.isEmpty }.joined(separator: "\n\n")
  }
}

extension ConversationModel {
  var helpers: [StageAgent] { agents.filter { $0.council == nil } }

  func summary(in app: AppModel) -> String? {
    if let ticket { return ticket.summary }

    return instance.flatMap { app.group.now(on: $0) }?.items.first { $0.key == key }?.summary
  }

  func voiceOn(_ app: AppModel, voice: ReplyVoice) -> Bool? {
    guard instance == nil, let speech = app.dashboard?.speech, speech.speaking else { return nil }

    return voice.choice ?? speech.listen
  }
}

extension View {
  func speaksReplies(_ model: ConversationModel, voice: ReplyVoice) -> some View {
    modifier(RepliesSpoken(model: model, voice: voice))
  }

  func takesAsks(_ model: ConversationModel, perform: @escaping (ConversationAsk.What) -> Void) -> some View {
    modifier(AsksTaken(model: model, perform: perform))
  }

  func opensCommits(_ links: CommitLinks, model: ConversationModel, opened: Binding<GitCommitRef?>) -> some View {
    modifier(CommitsOpened(links: links, model: model, opened: opened))
  }

  func followsConversation(_ chat: OpenChat, sideChat: Binding<String?>) -> some View {
    modifier(ConversationFollowed(chat: chat, sideChat: sideChat))
  }
}

private struct RepliesSpoken: ViewModifier {
  @Environment(AppModel.self) private var app
  let model: ConversationModel
  let voice: ReplyVoice

  func body(content: Content) -> some View {
    content
      .environment(voice)
      .onChange(of: model.voiceOn(app, voice: voice) == true, initial: true) { _, on in voice.speaks(on) }
      .onChange(of: model.newVoiceReply) { _, reply in speak(reply) }
  }

  private func speak(_ reply: String?) {
    guard voice.speaking, let reply, let client = model.client,
      let message = model.messages.last(where: { $0.id == reply })
    else { return }

    voice.listen(message.text, in: reply, client: client)
  }
}

private struct AsksTaken: ViewModifier {
  @Environment(AppModel.self) private var app
  let model: ConversationModel
  let perform: (ConversationAsk.What) -> Void
  @State private var asked: ConversationAsk.What?

  func body(content: Content) -> some View {
    content
      .task(id: app.conversationAsk) {
        guard let ask = app.conversationAsk, ask.key == model.key, model.instance == nil else { return }

        app.conversationAsk = nil
        asked = ask.what
      }
      .task(id: model.ticket == nil ? nil : asked) {
        guard model.ticket != nil, let asked else { return }

        self.asked = nil
        perform(asked)
      }
  }
}

@MainActor
private final class CommitURLOpener {
  var handle: (URL) -> OpenURLAction.Result = { _ in .systemAction }
  lazy var action = OpenURLAction { [weak self] url in
    self?.handle(url) ?? .systemAction
  }
}

private struct CommitsOpened: ViewModifier {
  @Environment(AppModel.self) private var app
  let links: CommitLinks
  let model: ConversationModel
  @Binding var opened: GitCommitRef?
  @State private var opener = CommitURLOpener()

  func body(content: Content) -> some View {
    opener.handle = { url in
      #if os(macOS)
        if let reference = FileReference(url), let directory = model.ticket?.workspace ?? model.ticket?.repository {
          let folder = CodeDirectory(path: directory, name: (directory as NSString).lastPathComponent)

          app.show(Place.code.path + [.editor(folder, reference.file, line: reference.line)])

          return .handled
        }
      #endif

      guard let commit = links.commit(url) else { return app.openLink(url, from: model.instance) }

      opened = commit

      return .handled
    }

    return
      content
      .environment(links)
      .environment(\.openURL, opener.action)
      .background { CommitLinkResolver(links: links, model: model, opened: $opened) }
      .navigationDestination(item: $opened) { commit in
        if let client = model.client {
          GitCommitScreen(git: links.git, client: client, commit: commit)
            .gitPrompts(links.git, client: client)
            .ignoresOtherPanesKeyboard()
            #if os(macOS)
              .hostsDrawers()
              .pageBack { opened = nil }
            #endif
        }
      }
  }
}

private struct CommitLinkResolver: View {
  @Environment(AppModel.self) private var app
  let links: CommitLinks
  let model: ConversationModel
  @Binding var opened: GitCommitRef?

  var body: some View {
    Color.clear
      .task(id: [String(model.messages.count), model.messages.last?.id ?? ""]) {
        await links.read(model.messages)

        guard let queries = model.client.map({ app.queries(for: $0) }) else { return }

        if model.ticket?.checkout != nil { await links.resolveCommits(queries) }

        #if os(macOS)
          if model.instance == nil, let directory = model.ticket?.workspace ?? model.ticket?.repository {
            await links.resolveFiles(in: directory, queries)
          }
        #endif
      }
      .onChange(of: links.git.asked) {
        guard links.git.asked != nil else { return }

        links.git.asked = nil
        opened = nil
      }
  }
}

private struct ConversationFollowed: ViewModifier {
  @Environment(AppModel.self) private var app
  let chat: OpenChat
  @Binding var sideChat: String?
  @Environment(\.dynamicTypeSize) private var typeSize
  @Environment(\.paneShown) private var paneShown
  @State private var appeared = false

  private var model: ConversationModel { chat.model }

  func body(content: Content) -> some View {
    content
      .detailSheet(
        item: Binding(get: { sideChat.map(SideQuestion.init) }, set: { sideChat = $0?.text })
      ) { question in
        SideChatSheet(question: question.text, parent: model.ticket).environment(model)
      }
      .onAppear {
        chat.appear(anew: !appeared)
        appeared = true
      }
      .background { ChatVmFollower(model: model) }
      .onChange(of: paneShown, initial: true) { _, shown in model.inView = shown }
      .task { await model.start(app, typeSize: typeSize) }
      .onChange(of: app.wakes) { model.wake() }
      .onChange(of: model.trouble == nil) { _, connected in if connected { chat.rows.inlinePages.retryFailed() } }
      .task(id: Following(connected: model.client != nil, shown: paneShown && sideChat == nil)) {
        guard paneShown, sideChat == nil else { return }

        await app.presence.follow { (screen: onScreen, key: model.key, client: model.client) }
      }
      .onDisappear {
        model.disappear()
        chat.voice.stop()
      }
  }

  private struct Following: Equatable {
    let connected: Bool
    let shown: Bool
  }

  private var onScreen: OnScreen { OnScreen(.chat(model.key), on: model.instance?.url ?? app.viewing?.url) }
}

private struct SideQuestion: Identifiable {
  let text: String
  var id: String { text }
}
