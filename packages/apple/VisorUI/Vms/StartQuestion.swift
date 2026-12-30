import SwiftUI
import VisorKit

enum StartAnswer: Equatable {
  case start(RunsIn.Pick?)
  case cancelled
}

@MainActor
final class StartQuestion: Identifiable {
  let runsIn: RunsIn
  let asks: RunsIn.Asks
  let picked: RunsIn.Pick?
  private var waiting: CheckedContinuation<StartAnswer, Never>?

  init(
    _ runsIn: RunsIn, asks: RunsIn.Asks, picked: RunsIn.Pick?, waiting: CheckedContinuation<StartAnswer, Never>
  ) {
    self.runsIn = runsIn
    self.asks = asks
    self.picked = picked
    self.waiting = waiting
  }

  func answer(_ answer: StartAnswer) {
    waiting?.resume(returning: answer)
    waiting = nil
  }
}

extension AppModel {
  func askBeforeStart(_ runsIn: RunsIn?, picked: RunsIn.Pick?) async -> StartAnswer {
    guard let runsIn, let asks = runsIn.asks, let client else { return .start(picked) }

    let vm = runsIn.resolved(picked)

    guard runsIn.asksAtStart(in: vm) else { return .start(picked) }

    if !asks.place, let list = try? await client.projectFiles(asks.project), list.files.isEmpty {
      _ = try? await queries(for: client).mutate(VmsService.setUp(asks.project, files: []))

      return .start(RunsIn.Pick(vm))
    }

    startQuestion?.answer(.cancelled)

    #if os(macOS)
      // oxlint-disable-next-line visor/comments -- only the main window shows the question, and a floating pane can ask while that window is closed or minimized
      MainWindowOpener.show()
    #endif

    return await withCheckedContinuation {
      startQuestion = StartQuestion(runsIn, asks: asks, picked: picked, waiting: $0)
    }
  }
}

extension View {
  func startQuestion() -> some View { modifier(StartQuestionSheet()) }
}

private struct StartQuestionSheet: ViewModifier {
  @Environment(AppModel.self) private var app
  @State private var id = UUID()

  private var question: Binding<StartQuestion?> {
    Binding {
      app.startQuestionHosts.last == id ? app.startQuestion : nil
    } set: {
      if app.startQuestionHosts.last == id { app.startQuestion = $0 }
    }
  }

  func body(content: Content) -> some View {
    content
      .sheet(item: question) { question in
        StartQuestionView(question: question).onDisappear {
          question.answer(.cancelled)

          if app.startQuestion === question { app.startQuestion = nil }
        }
      }
      .onAppear { app.startQuestionHosts.append(id) }
      .onDisappear { app.startQuestionHosts.removeAll { $0 == id } }
  }
}

private struct StartQuestionView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let question: StartQuestion
  @State private var place: String?
  @State private var list: ProjectFileList?
  @State private var ticked: Set<String> = []
  @State private var submission = Submission()
  @State private var tries = 0

  init(question: StartQuestion) {
    self.question = question
    _place = State(initialValue: question.runsIn.suggested(question.picked))
  }

  private var goes: String? {
    let vm = question.runsIn.resolved(question.picked)

    return question.asks.place ? RunsIn.afterAnswer(vm, project: place) : vm
  }

  private var asksFiles: Bool { question.runsIn.asksForFiles(in: goes) }
  private var filesRead: Int? { asksFiles ? tries : nil }
  private var filesFailed: Bool { asksFiles && list == nil && submission.problem != nil }
  private var ready: Bool { !submission.sending && (!asksFiles || list != nil) }

  private var title: String {
    let words = VmWords.shared.ask

    return question.asks.place
      ? words.title.replacing("{project}", with: ProjectGroups.repositoryName(question.asks.project))
      : words.filesTitle
  }

  var body: some View {
    #if os(macOS)
      desk.task(id: filesRead) { await load() }
    #else
      phone.task(id: filesRead) { await load() }
    #endif
  }

  private func load() async {
    submission.problem = nil

    guard asksFiles, list == nil, let client = app.client else { return }

    do {
      let read = try await client.projectFiles(question.asks.project)

      list = read
      ticked = read.picked
    } catch {
      if !Task.isCancelled { submission.problem = error.localizedDescription }
    }
  }

  private func start() {
    guard let client = app.client else { return }

    let pick = RunsIn.Pick(goes)
    let files = asksFiles ? list?.files.map(\.path).filter(ticked.contains) : nil

    let setUp = VmsService.setUp(
      question.asks.project, place: question.asks.place ? RunsIn.Pick(place) : nil, files: files)

    submission.run {
      try await app.queries(for: client).mutate(setUp)
      question.answer(.start(pick))
      dismiss()
    }
  }

  private func isTicked(_ path: String) -> Binding<Bool> {
    Binding(get: { ticked.contains(path) }, set: { if $0 { ticked.insert(path) } else { ticked.remove(path) } })
  }

  private var filesNote: String {
    let words = VmWords.shared.files

    return list?.more == true ? "\(words.note) \(words.more)" : words.note
  }

  #if os(macOS)
    private static let mostFilesHeight: CGFloat = 280
    private static let fileRowHeight: CGFloat = 28

    private var desk: some View {
      DeskSheet(title, width: 480) {
        if question.asks.place {
          VStack(alignment: .leading, spacing: Space.sm) {
            ForEach(question.runsIn.savable) { choice in
              Toggle(isOn: Binding(get: { place == choice.vm }, set: { _ in place = choice.vm })) {
                VStack(alignment: .leading, spacing: Space.xxs) {
                  Text(choice.label)

                  if let note = choice.note { Text(note).font(.desk(.caption)).foregroundStyle(Palette.muted) }
                }
              }
              .toggleStyle(BoardCheckStyle(mark: .radio))
            }
          }
        }

        if asksFiles { deskFiles }

        if let problem = submission.problem { SheetNote("", problem: problem) }

        if filesFailed { Button("Try again") { tries += 1 } }
      } actions: {
        Button("Cancel") { dismiss() }
        Button(VmWords.shared.ask.start, action: start)
          .buttonStyle(BoardButtonStyle(prominent: true))
          .keyboardShortcut(.defaultAction)
          .disabled(!ready)
      }
    }

    @ViewBuilder private var deskFiles: some View {
      if let list {
        if list.files.isEmpty {
          SheetNote(VmWords.shared.files.none)
        } else {
          SheetField(label: VmWords.shared.files.title) {
            SheetNote(filesNote)

            ScrollView {
              LazyVStack(alignment: .leading, spacing: 0) {
                ForEach(list.files) { file in
                  Toggle(isOn: isTicked(file.path)) { fileLabel(file) }
                    .toggleStyle(BoardCheckStyle())
                    .frame(minHeight: Self.fileRowHeight)
                }
              }
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollEdgeFades()
            .frame(height: min(Self.mostFilesHeight, CGFloat(list.files.count) * Self.fileRowHeight))
          }
        }
      } else if submission.problem == nil {
        LoadingRing()
      }
    }
  #else
    private var phone: some View {
      NavigationStack {
        List {
          if question.asks.place {
            Section {
              Picker(VmWords.shared.runsIn, selection: $place) {
                ForEach(question.runsIn.savable) { choice in
                  VStack(alignment: .leading, spacing: 2) {
                    Text(choice.label)

                    if let note = choice.note { Text(note).font(.caption).foregroundStyle(Palette.muted) }
                  }
                  .tag(choice.vm)
                }
              }
              .pickerStyle(.inline)
              .labelsHidden()
            } header: {
              Text(title)
            }
            .listRowBackground(Palette.panel)
          }

          if asksFiles { phoneFiles }

          if let problem = submission.problem {
            Text(problem).foregroundStyle(Palette.red).listRowBackground(Color.clear)
          }

          if filesFailed {
            Button("Try again") { tries += 1 }.listRowBackground(Palette.panel)
          }
        }
        .listScreen()
        .navigationTitle(ProjectGroups.repositoryName(question.asks.project))
        .inlineBarTitle()
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
          ToolbarItem(placement: .confirmationAction) {
            Button(VmWords.shared.ask.start, action: start).disabled(!ready)
          }
        }
      }
      .drawer()
    }

    @ViewBuilder private var phoneFiles: some View {
      if let list {
        Section {
          ForEach(list.files) { file in
            Toggle(isOn: isTicked(file.path)) { fileLabel(file) }.tint(Palette.accent)
          }
        } header: {
          if !list.files.isEmpty { Text(VmWords.shared.files.title) }
        } footer: {
          Text(list.files.isEmpty ? VmWords.shared.files.none : filesNote)
        }
        .listRowBackground(Palette.panel)
      } else if submission.problem == nil {
        LoadingRing().frame(maxWidth: .infinity).listRowBackground(Color.clear)
      }
    }
  #endif

  private func fileLabel(_ file: ProjectFileList.File) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(file.path).font(.mono(12)).lineLimit(1).truncationMode(.middle)

      if file.production == true {
        Text(VmWords.shared.files.production).font(.caption).foregroundStyle(Palette.muted)
      }
    }
  }
}
