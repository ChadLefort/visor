import SwiftUI
import VisorKit

#if os(macOS)
  /// What the mentions of one composer or transcript can name. `readsMentions` keeps it up to date.
  @Observable
  final class MentionLists {
    fileprivate(set) var sources = MentionSources()

    func sources(files: [String]) -> MentionSources {
      var sources = sources

      sources.files = files

      return sources
    }
  }

  struct MentionPlace {
    let client: VisorClient?
    let chat: String?
    let instances: () -> [LinkMember]
    let agents: () -> [StageAgent]
    /// Whether anything shown has an `@` in it, so a chat without one asks the server for nothing.
    let mentions: () -> Bool
  }

  extension MentionPlace {
    init(messagesOf model: ConversationModel, app: AppModel) {
      self.init(
        client: model.client, chat: model.ticket?.key,
        instances: {
          let link = model.instance == nil ? app.group.link : model.link

          return link?.mentioned(inVm: model.ticket?.workingVm) ?? []
        },
        agents: { model.agents },
        mentions: {
          model.messages.contains { $0.role == .user && $0.text.contains("@") }
            || model.pending.contains { $0.content.text.contains("@") }
            || model.starting?.message.contains("@") == true
        })
    }
  }

  extension View {
    func readsMentions(into lists: MentionLists, of place: MentionPlace) -> some View {
      background { MentionReader(lists: lists, place: place) }
    }
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI tracks what a view's body reads, so this leaf redraws for each key and list instead of the composer
  /// A view of its own, so a new dashboard or key typed redraws nothing but it.
  private struct MentionReader: View {
    private struct Watched: Hashable {
      let origin: URL?
      let chat: String?
      let mentions: Bool
    }

    @Environment(AppModel.self) private var app
    let lists: MentionLists
    let place: MentionPlace

    var body: some View {
      let queries = place.client.map { app.queries(for: $0) }
      let instances = place.instances()
      let remote = instances.isEmpty ? nil : place.chat
      let watched = Watched(origin: place.client?.server.origin, chat: remote, mentions: place.mentions())

      Color.clear
        .task(id: watched) {
          guard watched.mentions, let queries else { return }

          async let definitions: Void = queries[MentionService.definitions].watch()
          async let workflows: Void = queries[MentionService.workflows].watch()
          async let councils: Void = queries[MentionService.councils].watch()

          if let remote { await queries[MentionService.remoteChats(remote)].watch() }

          _ = await (definitions, workflows, councils)
        }
        .onChange(of: sources(queries, instances: instances, remote: remote), initial: true) { _, next in
          lists.sources = next
        }
    }

    private func sources(_ queries: QueryStore?, instances: [LinkMember], remote: String?) -> MentionSources {
      var sources = MentionSources()

      sources.instances = instances
      sources.models = app.catalog.models + app.catalog.hidden
      sources.agents = place.agents()
      sources.chats = (app.dashboard?.conversations ?? []).map { .init(key: $0.key, summary: $0.summary) }

      if let queries {
        sources.definitions = queries[MentionService.definitions].value ?? []
        sources.workflows = queries[MentionService.workflows].value ?? []
        sources.councils = queries[MentionService.councils].value ?? []
        sources.remoteChats = remote.flatMap { queries[MentionService.remoteChats($0)].value } ?? []
      }

      return sources
    }
  }
#endif
