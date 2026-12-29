import SwiftUI
import VisorKit

struct VoiceView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  @State private var status = Resource<SpeechStatus>()

  private var words: SpeechWords { .shared }

  var body: some View {
    SettingsList {
      BotAbout(words.about)

      if let speech = status.value {
        SpokenVoiceSection(speech: speech)
        DictationModelSection(speech: speech, status: status)
        ListenSection(speaking: speech.speaking)
      } else if let problem = status.problem {
        Section { Text(problem).foregroundStyle(Palette.muted) }
      } else {
        GhostSections(
          label: "Loading voices", sections: [GhostSection([.button("Voice")]), GhostSection([.button("Dictation")])])
      }

      AppDictationSection()

      if let missing = status.value?.missing, !missing.isEmpty {
        Section {
          ForEach(missing, id: \.self) {
            Text($0).font(.mono(.body)).foregroundStyle(Palette.text).textSelection(.enabled)
          }
        } header: {
          Text(words.setup)
        } footer: {
          Text(words.setupAbout)
        }
        .settingsSpan()
      }
    }
    .ringRefreshable { await load() }
    .task(id: status.value?.dictation.downloading) {
      await load()

      while status.value?.dictation.downloading == true {
        do { try await Task.sleep(for: SpeechStatus.downloadPoll) } catch { return }

        await window.seen()
        await load()
      }
    }
  }

  private func load() async { await status.load(app.client) { try await $0.speechStatus() } }
}

private struct SpokenVoiceSection: View {
  @Environment(AppModel.self) private var app
  let speech: SpeechStatus
  @State private var saving: String?
  @State private var sample = ReplyVoice(chat: "voice-sample")

  var body: some View {
    let words = SpeechWords.shared
    let chosen = saving ?? app.dashboard?.speech?.voice ?? speech.voice

    Section {
      if let voice = speech.voices.first(where: { $0.id == chosen }) {
        LabeledContent {
          HStack(spacing: Space.xs) {
            preview(voice)
            BoardPicker(
              title: words.voice, selection: Binding(get: { chosen }, set: choose),
              choices: speech.voices.map { ($0.id, $0.name) })
          }
          .disabled(!speech.speaking)
        } label: {
          Text(words.voice)
          Text(voice.description)
          if voice.installed == false { Text(words.download(voice)) }
          if let failed = sample.failed { Text(failed) }
        }
      }
    }
    .settingsSpan()
    .onDisappear { sample.stop() }
  }

  private func preview(_ voice: SpeechVoice) -> some View {
    let state = sample.state(of: voice.id)

    return Button {
      guard state == .idle, let client = app.client, let text = voice.sample else { return sample.stop() }

      sample.listen(text, in: voice.id, as: voice.id, client: client)
    } label: {
      switch state {
      case .idle: Label("Preview", systemImage: "waveform")
      case .loading: Text(voice.installed == false ? "Downloading \(voice.name)…" : "Warming up…")
      case .playing: Label("Stop", systemImage: "stop.fill")
      }
    }
    .buttonStyle(BoardButtonStyle())
  }

  private func choose(_ id: String) {
    sample.stop()
    saving = id

    Task {
      await app.attempt("Couldn't change the voice") { try await $0.chooseVoice(id) }
      saving = nil
    }
  }
}

private struct DictationModelSection: View {
  @Environment(AppModel.self) private var app
  let speech: SpeechStatus
  let status: Resource<SpeechStatus>
  @State private var saving: String?

  var body: some View {
    let words = SpeechWords.shared
    let chosen = saving ?? speech.dictation.model

    Section {
      if let model = WhisperModel.find(chosen) {
        let state = speech.dictation.state(of: model.id)

        LabeledContent {
          HStack(spacing: Space.xs) {
            if state == .missing {
              Button("Download \(model.sizeLabel)") { download(model) }.buttonStyle(BoardButtonStyle())
            }

            BoardPicker(
              title: words.dictation, selection: Binding(get: { chosen }, set: choose),
              choices: WhisperModel.all.map { ($0.id, "\($0.name) · \($0.sizeLabel)") })
          }
          .disabled(!speech.dictation.available)
        } label: {
          Text(words.dictation)
          Text(model.detail)
          Text(words.model(state))
        }
      }
    }
    .settingsSpan()
  }

  private func choose(_ id: String) {
    saving = id

    Task {
      await app.attempt("Couldn't change the model") {
        try await $0.chooseDictation(id)
        status.set(try await $0.speechStatus())
      }
      saving = nil
    }
  }

  private func download(_ model: WhisperModel) {
    Task {
      await app.attempt("Couldn't download the model") { status.set(try await $0.downloadDictation(model.id)) }
    }
  }
}

private struct ListenSection: View {
  @Environment(AppModel.self) private var app
  let speaking: Bool
  @State private var saving: Bool?

  var body: some View {
    let words = SpeechWords.shared
    let about = words.listenAbout

    Section {
      Toggle(isOn: Binding(get: { saving ?? app.dashboard?.speech?.listen ?? false }, set: save)) {
        Text(words.listen)
        Text("\(about.everywhere) \(Text(about.command).font(.mono(.caption))) \(about.mac)")
          .fixedSize(horizontal: false, vertical: true)
      }
      .disabled(!speaking)
    }
    .settingsSpan()
  }

  private func save(_ on: Bool) {
    saving = on

    Task {
      await app.attempt("Couldn't turn \(on ? "on" : "off") Listen") { try await $0.listen(on) }
      saving = nil
    }
  }
}

private struct AppDictationSection: View {
  @State private var dictation = Dictation()
  @State private var heard = ""

  private var speech: WhisperStore { WhisperStore.shared }

  var body: some View {
    Section {
      LabeledContent {
        BoardPicker(
          title: "Speech engine", selection: Binding(get: { speech.engine }, set: { speech.engine = $0 }),
          choices: DictationEngine.allCases.map { ($0, $0.title) })
      } label: {
        Text("Speech engine")
        Text(speech.engine.subtitle)
      }

      if speech.engine == .whisper { ForEach(WhisperModel.all) { AppWhisperRow(model: $0, store: speech) } }

      if let error = speech.error {
        Label(error, systemImage: "exclamationmark.triangle").foregroundStyle(Palette.yellow)
      }

      if dictation.active {
        DictationBar(dictation: dictation)
      } else {
        LabeledContent {
          Button("Record", systemImage: "mic") {
            heard = ""
            dictation.start { heard = $0 }
          }
          .buttonStyle(BoardButtonStyle())
        } label: {
          Text("Test transcription")
          Text(heard.isEmpty ? "Record a few words to see what this app hears" : heard)
            .fixedSize(horizontal: false, vertical: true)
        }
      }
    } header: {
      Text("Dictation in this app")
    } footer: {
      Text("This app hears you with its own engine. The model above is for dictating in a browser.")
    }
    .settingsSpan()
    .dictationFailureAlert(dictation)
    .onAppear { speech.refreshInstalled() }
    .onDisappear { dictation.cancel() }
  }
}

private struct AppWhisperRow: View {
  let model: WhisperModel
  let store: WhisperStore

  var body: some View {
    let installed = store.installed.contains(model.id)

    LabeledContent {
      HStack(spacing: Space.xs) {
        if let progress = store.progress[model.id] {
          ProgressView(value: progress).tint(Palette.accent).frame(width: 120)
          Button("Cancel") { store.cancelDownload(model) }.buttonStyle(BoardButtonStyle())
        } else if installed {
          if store.activeModel?.id == model.id {
            Label("In use", systemImage: "checkmark").foregroundStyle(Palette.accent)
          } else {
            Button("Use") { store.select(model) }.buttonStyle(BoardButtonStyle())
          }

          Button("Delete \(model.name)", systemImage: "trash", role: .destructive) { store.delete(model) }
            .labelStyle(QuietIconLabel())
            .buttonStyle(QuietButtonStyle())
            .hint("Delete \(model.name)")
        } else {
          Button("Download \(model.sizeLabel)") { store.download(model) }.buttonStyle(BoardButtonStyle())
        }
      }
    } label: {
      Text(model.name)
      Text(model.detail)
    }
  }
}
