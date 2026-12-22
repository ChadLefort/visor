import SwiftUI
import VisorKit

struct PhoneCodeFinderSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let initialKind: CodeFinderState.PickerKind
  let directory: CodeDirectory
  var directories: [CodeDirectory] = []
  let onOpen: (CodeDirectory, String, Int?) -> Void

  @State private var model = CodeFinderModel()
  @State private var picker: CodeFinderState.PickerKind
  @State private var grep: CodeFinderState.GrepKind = .plain
  @State private var options = CodeGrepOptions()
  @State private var pathFilter = ""
  @State private var editingPaths = false

  init(
    initialKind: CodeFinderState.PickerKind,
    directory: CodeDirectory,
    directories: [CodeDirectory] = [],
    onOpen: @escaping (CodeDirectory, String, Int?) -> Void
  ) {
    self.initialKind = initialKind
    self.directory = directory
    self.directories = directories
    self.onOpen = onOpen
    _picker = State(initialValue: initialKind)
  }

  private var activeDirectory: CodeDirectory { model.chosenDirectory ?? directory }

  var body: some View {
    NavigationStack {
      List {
        if let error = model.error {
          Section {
            Label(error, systemImage: "exclamationmark.triangle")
              .font(.footnote)
              .foregroundStyle(Palette.yellow)
          }
          .listRowBackground(Palette.panel)
        }

        if picker == .grep, editingPaths {
          Section("Path filter") {
            TextField("e.g. src/ *.ts !*.test.ts", text: $pathFilter)
              .font(.mono(13))
              .textInputAutocapitalization(.never)
              .autocorrectionDisabled()
              .onSubmit { applyPathFilter() }

            HStack {
              Button("Apply") { applyPathFilter() }
              Spacer()
              if !options.paths.isEmpty {
                Button("Clear", role: .destructive) {
                  pathFilter = ""
                  options.paths = ""
                  editingPaths = false
                }
              }
            }
            .buttonStyle(.borderless)
          }
          .listRowBackground(Palette.panel)
        }

        if model.rows.isEmpty {
          Section {
            HStack(spacing: 10) {
              if model.searching { ProgressView().controlSize(.small) }
              Text(model.emptyText(picker: picker, hasDirectory: true))
                .font(.footnote)
                .foregroundStyle(Palette.muted)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 8)
          }
          .listRowBackground(Palette.panel)
        } else {
          Section {
            ForEach(model.rows) { row in
              resultRow(row)
            }
          } header: {
            HStack {
              Text(activeDirectory.name)
              Spacer()
              Text(model.countText(picker: picker)).font(.mono(12))
            }
          }
          .listRowBackground(Palette.panel)
        }
      }
      .listScreen()
      .navigationTitle(picker == .files ? "Find file" : "Search code")
      .inlineBarTitle()
      .searchable(
        text: $model.query,
        placement: .navigationBarDrawer(displayMode: .always),
        prompt: picker == .files ? "Filename or path:line" : "Search file contents"
      )
      .textInputAutocapitalization(.never)
      .autocorrectionDisabled()
      .pinnedBar(.top) {
        Picker("Mode", selection: $picker) {
          ForEach(CodeFinderState.PickerKind.allCases, id: \.self) { kind in
            Text(kind.title).tag(kind)
          }
        }
        .segmentedTabs(picker)
      }
      .barItems {
        ToolbarItem(placement: .cancellationAction) {
          Button("Close", systemImage: "xmark") { dismiss() }
        }

        ToolbarItemGroup(placement: .topBarTrailing) {
          if directories.count > 1 {
            Menu {
              ForEach(directories) { item in
                Button {
                  model.chosenDirectory = item
                } label: {
                  if item.path == activeDirectory.path {
                    Label(item.name, systemImage: "checkmark")
                  } else {
                    Text(item.name)
                  }
                }
              }
            } label: {
              Label("Folder", systemImage: "folder")
            }
          }

          if picker == .grep {
            grepMenu
          }
        }
      }
      .task(id: searchKey) {
        model.search(
          client: app.client, directory: activeDirectory, picker: picker, grep: grep, options: options)
      }
    }
    .drawer()
  }

  private var searchKey: String {
    "\(activeDirectory.path)|\(picker.rawValue)|\(grep.rawValue)|\(options.matchCase)|\(options.wholeWord)|\(options.paths)|\(model.query)"
  }

  private var grepMenu: some View {
    Menu {
      Picker("Match mode", selection: $grep) {
        ForEach(CodeFinderState.GrepKind.allCases, id: \.self) { kind in
          Text(kind.title).tag(kind)
        }
      }

      Divider()

      Toggle("Match case", isOn: $options.matchCase)
      Toggle("Whole word", isOn: $options.wholeWord)

      Button {
        pathFilter = options.paths
        editingPaths.toggle()
      } label: {
        Label(
          options.paths.isEmpty ? "Filter paths..." : "Paths: \(options.paths)",
          systemImage: "line.3.horizontal.decrease.circle")
      }
    } label: {
      Label("Options", systemImage: "slider.horizontal.3")
    }
  }

  private func resultRow(_ row: FinderRow) -> some View {
    Button {
      dismiss()
      onOpen(activeDirectory, row.path, row.line)
    } label: {
      HStack(alignment: .top, spacing: 10) {
        FileTypeIcon(path: row.path, size: 16).padding(.top, 2)

        VStack(alignment: .leading, spacing: 3) {
          HStack(spacing: 6) {
            if picker == .files {
              Text(FinderRow.highlightFileName(row.name, query: model.query, baseColor: Palette.text))
                .font(.mono(13.5))
                .lineLimit(1)
            } else {
              Text(row.name)
                .font(.mono(13.5, weight: .medium))
                .foregroundStyle(Palette.text)
                .lineLimit(1)
            }

            if let line = row.line {
              Text(":\(line)")
                .font(.mono(12))
                .foregroundStyle(Palette.accent)
            }

            Spacer(minLength: 4)

            if let status = row.status {
              Text(FileIcon.letter(status))
                .font(.mono(12, weight: .bold))
                .foregroundStyle(FileIcon.tint(status))
            }
          }

          if !row.directory.isEmpty {
            Text(row.directory)
              .font(.mono(11.5))
              .foregroundStyle(Palette.dim)
              .lineLimit(1)
              .truncationMode(.head)
          }

          if let text = row.text {
            Text(FinderRow.highlightMatch(text: text, ranges: row.ranges))
              .font(.mono(12.5))
              .foregroundStyle(Palette.muted)
              .lineLimit(2)
          }
        }
      }
    }
  }

  private func applyPathFilter() {
    options.paths = pathFilter.trimmingCharacters(in: .whitespacesAndNewlines)
    editingPaths = false
  }
}
