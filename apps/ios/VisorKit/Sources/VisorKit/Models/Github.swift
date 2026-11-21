import Foundation

/// A check's or run's state; anything a newer server adds reads as neutral.
public enum GithubCheckState: String, Codable, Sendable, CaseIterable {
  case failed, running, none, neutral, passed

  public init(from decoder: any Decoder) throws {
    self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .neutral
  }

  /// Failing first, then running, so a summary never hides a problem.
  public var order: Int { Self.allCases.firstIndex(of: self) ?? 0 }

  public var label: String {
    switch self {
    case .failed: "Failed"
    case .running: "Running"
    case .none: "No checks yet"
    case .neutral: "Skipped or cancelled"
    case .passed: "Passed"
    }
  }

  /// How a run or job's state reads, as GitHub words it.
  public var runLabel: String {
    switch self {
    case .failed: "Failed"
    case .running: "In progress"
    case .none: "Queued"
    case .neutral: "Skipped or cancelled"
    case .passed: "Succeeded"
    }
  }
}

/// Open, closed or merged; anything else reads as open.
public enum PullState: String, Codable, Sendable {
  case open, closed, merged

  public init(from decoder: any Decoder) throws {
    self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .open
  }
}

/// The review decision; anything else reads as not reviewed.
public enum PullReview: String, Codable, Sendable {
  case approved, changes, required, none

  public init(from decoder: any Decoder) throws {
    self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .none
  }
}

public struct GithubLabel: Codable, Sendable, Hashable {
  public let name: String
  /// GitHub's hex colour, without the #.
  public let color: String?
  public let description: String?
}

/// A pull request as the lists show it, from `/api/github/pulls`.
public struct GithubPull: Codable, Sendable, Hashable, Identifiable {
  /// Where it sits in a stack, counted up from the base branch.
  public struct StackPlace: Codable, Sendable, Hashable {
    public let number: Int
    public let position: Int
    public let size: Int
  }

  public let repository: String
  public let number: Int
  public let title: String
  public let url: String
  public let author: String
  public let draft: Bool
  public let state: PullState
  public let branch: String
  public let base: String
  public let additions: Int
  public let deletions: Int
  public let review: PullReview
  /// `mergeable`, `conflicting` or `unknown`.
  public let mergeable: String
  public let checks: GithubCheckState
  public let labels: [GithubLabel]
  public let updatedAt: String
  public let stack: StackPlace?

  public var id: String { "\(repository)#\(number)" }
  public var updated: Date { ISO8601.date(updatedAt) ?? .distantPast }
  public var conflicts: Bool { state == .open && mergeable == "conflicting" }

  /// Its stage in Visor's colours: a review's while open, a draft not started, merged or stopped.
  public var stage: String {
    switch state {
    case .merged: return "merged"
    case .closed: return "stopped"
    case .open where draft: return "new"
    case .open:
      switch review {
      case .approved: return "approved"
      case .changes: return "changes"
      case .required, .none: return "review"
      }
    }
  }

  /// What its stage says in words.
  public var statusLabel: String {
    switch state {
    case .merged: return "Merged"
    case .closed: return "Closed"
    case .open where draft: return "Draft"
    case .open:
      switch review {
      case .approved: return "Approved"
      case .changes: return "Changes requested"
      case .required: return "Review required"
      case .none: return "Open"
      }
    }
  }
}

/// The owner's open pull requests and the ones waiting on their review.
public struct GithubPulls: Codable, Sendable, Hashable {
  public let login: String
  public let authored: [GithubPull]
  public let reviewing: [GithubPull]

  /// Pull requests by repository, the most recently active first, each newest first.
  public static func byRepository(_ pulls: [GithubPull]) -> [(repository: String, pulls: [GithubPull])] {
    let sorted = pulls.sorted { $0.updated > $1.updated }
    var order: [String] = []
    var groups: [String: [GithubPull]] = [:]

    for pull in sorted {
      if groups[pull.repository] == nil { order.append(pull.repository) }

      groups[pull.repository, default: []].append(pull)
    }

    return order.map { ($0, groups[$0] ?? []) }
  }
}

/// A check on the head commit. Actions jobs carry their run and job, whose steps and log Visor reads.
public struct GithubCheck: Codable, Sendable, Hashable, Identifiable {
  public let name: String
  public let workflow: String?
  public let state: GithubCheckState
  public let url: String?
  public let runId: Int?
  public let jobId: Int?

  public var id: String { "\(workflow ?? ""):\(name):\(jobId.map(String.init) ?? "")" }

  /// Checks by workflow, failures first in each and the workflow with the worst first.
  public static func byWorkflow(_ checks: [GithubCheck]) -> [(workflow: String, checks: [GithubCheck])] {
    var order: [String] = []
    var groups: [String: [GithubCheck]] = [:]

    for check in checks.sorted(by: { $0.state.order < $1.state.order }) {
      let workflow = check.workflow ?? "Other checks"

      if groups[workflow] == nil { order.append(workflow) }

      groups[workflow, default: []].append(check)
    }

    return order.map { ($0, groups[$0] ?? []) }
  }
}

public struct GithubComment: Codable, Sendable, Hashable {
  public let author: String
  public let avatar: String?
  public let body: String
  public let createdAt: String
  /// `approved`, `changes` or `commented` when the comment is a review's.
  public let review: String?
}

/// An inline review thread on the diff.
public struct GithubThread: Codable, Sendable, Hashable, Identifiable {
  public let id: String
  public let path: String
  public let side: String
  public let line: Int
  public let resolved: Bool
  public let outdated: Bool
  public let comments: [GithubComment]
}

/// Someone asked to review, or who has.
public struct GithubReviewer: Codable, Sendable, Hashable, Identifiable {
  public let login: String
  public let avatar: String?
  /// `requested` while their review is owed, else `approved`, `changes` or `commented`.
  public let state: String
  public let team: String?

  public var id: String { team.map { "team:\($0)" } ?? login }
}

/// The stack a pull request belongs to, its parts from the base branch up.
public struct GithubStack: Codable, Sendable, Hashable {
  public struct Part: Codable, Sendable, Hashable, Identifiable {
    public let number: Int
    public let title: String
    public let branch: String
    public let state: PullState
    public let draft: Bool
    public let position: Int

    public var id: Int { number }
  }

  public let number: Int
  public let base: String
  public let pulls: [Part]
}

/// A pull request on its own page, from `/api/github/pulls/:owner/:name/:number`.
public struct GithubPullDetail: Codable, Sendable, Hashable {
  public let pull: GithubPull
  public let reviewers: [GithubReviewer]
  public let authorAvatar: String?
  /// Who gh is signed in as.
  public let viewer: String
  public let body: String
  public let checks: [GithubCheck]
  public let comments: [GithubComment]
  public let threads: [GithubThread]
  public let stack: GithubStack?
}

/// An Actions run, from `/api/github/runs`.
public struct GithubRun: Codable, Sendable, Hashable, Identifiable {
  public let repository: String
  public let id: Int
  public let title: String
  public let workflow: String
  public let branch: String
  public let event: String
  public let state: GithubCheckState
  public let url: String
  public let createdAt: String

  public var created: Date { ISO8601.date(createdAt) ?? .distantPast }
}

public struct GithubJob: Codable, Sendable, Hashable, Identifiable {
  public struct Step: Codable, Sendable, Hashable {
    public let name: String
    public let state: GithubCheckState
  }

  public let id: Int
  public let name: String
  public let state: GithubCheckState
  public let url: String?
  public let steps: [Step]
}

/// A run with its jobs and their steps, from `/api/github/runs/:owner/:name/:id`.
public struct GithubRunDetail: Codable, Sendable, Hashable {
  public let run: GithubRun
  public let jobs: [GithubJob]

  /// Whether a re-run of failed jobs has anything to do.
  public var failed: Bool { run.state == .failed || jobs.contains { $0.state == .failed } }
}

/// A job's log, from `/api/github/jobs/:owner/:name/:id/log`; `truncated` when only its end fit.
public struct GithubJobLog: Codable, Sendable, Hashable {
  public struct Section: Sendable, Hashable, Identifiable {
    public let step: String
    public let lines: [String]

    public var id: String { step }
  }

  public let text: String
  public let truncated: Bool

  /// The log by step. gh writes each line as `job<TAB>step<TAB>time text`, which reads as the text.
  public var sections: [Section] {
    var order: [String] = []
    var lines: [String: [String]] = [:]

    for line in text.split(separator: "\n", omittingEmptySubsequences: false) {
      let parts = line.split(separator: "\t", maxSplits: 2, omittingEmptySubsequences: false)
      let step = parts.count == 3 ? String(parts[1]) : ""
      var shown = String(parts.count == 3 ? parts[2] : line).replacingOccurrences(of: "\u{FEFF}", with: "")

      if let stamp = shown.firstMatch(of: /^\d{4}-\d{2}-\d{2}T[\d:.]+Z ?/) { shown.removeSubrange(stamp.range) }

      if lines[step] == nil { order.append(step) }

      lines[step, default: []].append(shown)
    }

    return order.map { Section(step: $0, lines: lines[$0] ?? []) }
  }
}

/// One file of a pull request's unified diff, from `/api/github/pulls/:owner/:name/:number/diff`.
public struct PatchFile: Sendable, Hashable, Identifiable {
  public struct Hunk: Sendable, Hashable, Identifiable {
    public let id: Int
    public let header: String
    public let lines: [DiffLine]
  }

  public let path: String
  /// The name it had before a rename.
  public let previousPath: String?
  public let added: Bool
  public let deleted: Bool
  public let hunks: [Hunk]

  public var id: String { path }
  public var additions: Int { hunks.reduce(0) { $0 + $1.lines.count { $0.kind == .added } } }
  public var deletions: Int { hunks.reduce(0) { $0 + $1.lines.count { $0.kind == .removed } } }

  /// The files of a `git diff`, each hunk's lines numbered in the new file.
  public static func parse(_ patch: String) -> [PatchFile] {
    var files: [PatchFile] = []
    var path = ""
    var previous: String?
    var added = false
    var deleted = false
    var hunks: [Hunk] = []
    var header: String?
    var lines: [DiffLine] = []
    var number = 0
    var started = false

    func closeHunk() {
      if let header { hunks.append(Hunk(id: hunks.count, header: header, lines: lines)) }

      header = nil
      lines = []
    }

    func closeFile() {
      closeHunk()

      if started {
        files.append(
          PatchFile(
            path: path, previousPath: previous == path ? nil : previous, added: added, deleted: deleted, hunks: hunks))
      }

      path = ""
      previous = nil
      added = false
      deleted = false
      hunks = []
    }

    for line in patch.split(separator: "\n", omittingEmptySubsequences: false).map(String.init) {
      if line.hasPrefix("diff --git ") {
        closeFile()
        started = true

        // `diff --git a/old b/new`, until the --- and +++ lines say exactly.
        if let split = line.range(of: " b/", options: .backwards) {
          path = String(line[split.upperBound...])
          previous = String(line.dropFirst("diff --git a/".count).prefix(upTo: split.lowerBound))
        }
      } else if header == nil, line.hasPrefix("--- ") {
        if line == "--- /dev/null" { added = true } else { previous = String(line.dropFirst(6)) }
      } else if header == nil, line.hasPrefix("+++ ") {
        if line == "+++ /dev/null" { deleted = true } else { path = String(line.dropFirst(6)) }
      } else if line.hasPrefix("@@") {
        closeHunk()
        header = line
        number = line.firstMatch(of: /\+(\d+)/).flatMap { Int($0.1) } ?? 1
      } else if header != nil {
        let text = String(line.dropFirst())

        switch line.first {
        case "+":
          lines.append(DiffLine(id: lines.count, kind: .added, text: text, number: number))
          number += 1
        case "-":
          lines.append(DiffLine(id: lines.count, kind: .removed, text: text, number: nil))
        case " ":
          lines.append(DiffLine(id: lines.count, kind: .kept, text: text, number: number))
          number += 1
        default: break
        }
      }
    }

    closeFile()

    return files
  }
}
