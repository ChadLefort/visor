import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- GitHub bills re-runs against Actions minutes
/// It asks first, since a re-run spends the repository's Actions minutes.
enum Rerun: Hashable {
  case failed, all
  case job(GithubJob)

  var onlyJob: GithubJob? {
    if case .job(let job) = self { return job }

    return nil
  }

  var title: String {
    switch self {
    case .failed: "Re-run failed jobs"
    case .all: "Re-run all jobs"
    case .job: "Re-run job"
    }
  }

  var question: String {
    if case .job(let job) = self { return "Re-run \(job.name)?" }

    return "\(title)?"
  }

  func warning(workflow: String?) -> String {
    let what =
      switch self {
      case .job: "GitHub runs this job again on the same commit, along with any jobs that depend on it."
      case .failed:
        "GitHub starts a new attempt of \(workflow ?? "the workflow") on the same commit, rerunning failed jobs and their dependents."
      case .all:
        "GitHub starts a new attempt of \(workflow ?? "the workflow") on the same commit, including all jobs."
      }

    return "\(what) This uses the repository's Actions minutes."
  }
}

extension AppModel {
  func start(_ rerun: Rerun, repository: String, run id: Int) async -> Bool {
    let started: Void? = await attempt("Couldn't re-run") { client in
      switch rerun {
      case .job(let job): try await client.rerun(repository, job: job.id)
      case .failed: try await client.rerun(repository, run: id, failedOnly: true)
      case .all: try await client.rerun(repository, run: id, failedOnly: false)
      }
    }

    return started != nil
  }
}
