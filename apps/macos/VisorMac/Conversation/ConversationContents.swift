import SwiftUI
import VisorKit

struct ConversationContents: View {
  @Bindable var visit: ConversationVisit
  let title: String
  let place: String
  let links: Cached<TicketLinks>?
  let layout: DiffLayout
  let pane: PaneID?
  var composing: FocusState<Bool>.Binding
  let showChanges: () -> Void
  let toggleChecklist: () -> Void
  @Environment(Keyboard.self) private var keyboard
  @Environment(\.accessibilityReduceMotion) private var still

  private var model: ConversationModel { visit.model }
  private var git: GitModel { visit.git }

  var body: some View {
    let showsDiff = visit.showsDiff

    ConversationPane(
      chat: visit.chat, draft: visit.draft, showsChecklist: visit.showsChecklist, commit: $visit.commit,
      composing: composing
    )
    .opacity(showsDiff ? 0 : 1)
    .disabled(showsDiff)
    .accessibilityHidden(showsDiff)
    .overlay {
      if visit.showsReview {
        ReviewDiffPane(review: visit.review, layout: layout).screenBackground()
      } else if let reviewing = visit.reviewing, let diff = visit.diff {
        ConversationDiffScreen(git: git, diff: diff)
          .id(reviewing.id)
          .screenBackground()
      }
    }
    .safeAreaBar(edge: .top, spacing: 0) {
      VStack(spacing: 0) {
        if !showsDiff, keyboard.focusing {
          ConversationFocusRow(external: links?.value, open: visit.showsChecklist, toggle: toggleChecklist) {
            ChatFocusTitle(title: title, place: place)
          }
          .vimControls(.runHeader)
        }
      }
    }
    .overlay(alignment: .topTrailing) { ChecklistOverlay(visit: visit, composing: composing) }
    .animation(DeskMotion.panel(still: still), value: visit.showsChecklist)
    .task(id: model.ticket != nil) { if model.ticket != nil { await links?.watch() } }
    .takesAsks(model) { asked in
      switch asked {
      case .prompt(let next): visit.prompt = next
      case .git: showChanges()
      }
    }
    .gitPrompts(git, client: model.client, isActive: git.opening == nil)
    .onChange(of: git.asked) {
      guard git.asked != nil else { return }

      git.asked = nil
      git.opening = nil
      visit.reviewing = nil
    }
    .onChange(of: visit.reviewing) {
      visit.diff = visit.reviewing.map {
        ConversationDiffScreen.diff(directory: model.ticket?.checkout ?? "", scope: $0.scope)
      }
    }
    .onChange(of: model.ticket?.awaitsReview) { visit.readingTranscript = false }
    .onChange(of: showsDiff) { if showsDiff { visit.showsChecklist = false } }
    .opensLinkedPanesForTools(model: model, pane: pane)
    .onDisappear { RecentChats.shared.keep(visit.chat) }
  }
}

private struct ChecklistOverlay: View {
  let visit: ConversationVisit
  let composing: FocusState<Bool>.Binding
  @Environment(\.paneWidth) private var paneWidth
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    if visit.showsChecklist, !visit.showsDiff, visit.model.loaded {
      ZStack(alignment: .topTrailing) {
        Color.clear
          .ignoresSafeArea(edges: [.bottom, .horizontal])
          .contentShape(.rect)
          .onTapGesture { visit.closeChecklist() }
          .accessibilityHidden(true)

        MacProgressPanel(close: visit.closeChecklist) {
          visit.addRun()
          visit.closeChecklist()
          composing.wrappedValue = true
        }
        .frame(maxWidth: min(560, max((paneWidth ?? 1200) - 24, 300)))
        .padding(.top, Space.xs)
        .padding(.trailing, 12)
        .transition(DeskMotion.palette(still: still))
      }
    }
  }
}
