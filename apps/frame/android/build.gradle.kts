import com.android.build.api.variant.HostTestBuilder
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import javax.inject.Inject

plugins {
  id("com.android.application") version "9.5.3"
  id("org.jetbrains.kotlin.android") version "2.5.0" apply false
}

/**
 * Writes the mascot's pixels, One Dark's colors and the frame's shared rules as Kotlin, from
 * `@visor/brand`, the design system and `@visor/shared`, with `tools/generate.ts`. It needs Bun:
 * `-Pbun=<path>` or `BUN` names it, else `bun` on PATH.
 */
abstract class GenerateFrameSources : DefaultTask() {
  @get:InputFiles
  @get:PathSensitive(PathSensitivity.RELATIVE)
  abstract val sources: ConfigurableFileCollection

  @get:Input
  abstract val bun: Property<String>

  @get:Internal
  abstract val script: RegularFileProperty

  @get:OutputDirectory
  abstract val outputDir: DirectoryProperty

  @get:Inject
  abstract val exec: ExecOperations

  @TaskAction
  fun generate() {
    val out = outputDir.get().asFile
    out.deleteRecursively()
    out.mkdirs()
    exec.exec { commandLine(bun.get(), script.get().asFile.path, out.path) }
  }
}

val repo = rootDir.resolve("../../..")

val generateFrameSources = tasks.register<GenerateFrameSources>("generateFrameSources") {
  script.set(file("tools/generate.ts"))
  sources.from(
    "tools/generate.ts",
    repo.resolve("packages/brand/src/mascot.ts"),
    repo.resolve("packages/brand/src/mascot-mark.ts"),
    repo.resolve("packages/design-system/tokens.json"),
    repo.resolve("apps/frame/build/tokens.ts"),
    repo.resolve("apps/frame/src/today/markdown-cases.ts"),
    repo.resolve("apps/frame/src/today/qr-cases.ts"),
    repo.resolve("apps/frame/src/cards/dial.ts"),
    repo.resolve("apps/frame/src/cards/dial-cases.ts"),
    repo.resolve("apps/frame/src/theme/derived-cases.ts"),
    repo.resolve("packages/shared/src/calendar/calendar-sources.ts"),
    // Every shared frame module the script reads, and those they import.
    fileTree(repo.resolve("packages/shared/src/frame")) {
      include("*.ts")
      exclude("*.test.ts")
    },
  )
  bun.set(
    providers.gradleProperty("bun").orElse(providers.environmentVariable("BUN")).orElse("bun"),
  )
  outputDir.set(layout.buildDirectory.dir("generated/visor"))
}

/** The release keystore from the environment, as build.sh took it; without one, the debug key signs. */
val keystore: String? = System.getenv("VISOR_FRAME_KEYSTORE")

android {
  namespace = "com.visor.frame"
  compileSdk = 34

  defaultConfig {
    applicationId = "com.visor.frame"
    // The frame runs Android 6. Target 28: Android 15 refuses targets below 24 and Android 14 warns
    // below 28; 30 and up would need package visibility changes the frame doesn't want.
    minSdk = 23
    targetSdk = 28
    // A release passes Visor's version and its code (build/release-apk.ts); a frame built by hand is 1, "dev".
    versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
    versionName = System.getenv("VERSION_NAME") ?: "dev"
    testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
  }

  sourceSets["main"].res.directories.apply {
    clear()
    add("res")
  }

  signingConfigs {
    if (keystore != null) {
      create("release") {
        storeFile = file(keystore)
        storePassword = System.getenv("VISOR_FRAME_KEYSTORE_PASS")
          ?: error("Set VISOR_FRAME_KEYSTORE_PASS for the release keystore")
        keyAlias = System.getenv("VISOR_FRAME_KEY_ALIAS") ?: "frame"
        keyPassword = System.getenv("VISOR_FRAME_KEY_PASS") ?: storePassword
      }
    }
  }

  buildTypes {
    release {
      isMinifyEnabled = true
      isShrinkResources = true
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
      signingConfig = signingConfigs.findByName("release") ?: signingConfigs["debug"]
    }
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }

  testOptions {
    // android.util.Log and friends answer defaults on the JVM; the tested code is plain Kotlin.
    unitTests.isReturnDefaultValues = true
  }

  packaging {
    resources.excludes += listOf("META-INF/*.version", "META-INF/**/*.kotlin_module", "kotlin/**")
  }

  lint {
    // Sideloaded with adb, never published to Google Play, whose target floor this is.
    disable += "ExpiredTargetSdkVersion"
  }

  dependenciesInfo {
    includeInApk = false
    includeInBundle = false
  }
}

androidComponents {
  // oxlint-disable-next-line visor/comments
  // AGP 9 only enables unit tests for testBuildType (debug) by default.
  beforeVariants(selector().withBuildType("release")) { variant ->
    variant.hostTests[HostTestBuilder.UNIT_TEST_TYPE]?.enable = true
  }
  onVariants { variant ->
    variant.sources.kotlin?.addGeneratedSourceDirectory(
      generateFrameSources,
      GenerateFrameSources::outputDir,
    )
  }
}

kotlin {
  compilerOptions {
    jvmTarget.set(JvmTarget.JVM_17)
  }
}

dependencies {
  implementation("com.squareup.okhttp3:okhttp:4.12.1")
  implementation("com.squareup.okhttp3:okhttp-sse:4.12.1")

  testImplementation("junit:junit:4.13.2")
  // Android's org.json is a stub off the device.
  testImplementation("org.json:json:20260814")
  testImplementation("com.squareup.okhttp3:mockwebserver:4.12.1")
  testImplementation("com.squareup.okhttp3:okhttp-tls:4.12.1")

  androidTestImplementation("androidx.test:runner:1.7.0")
  androidTestImplementation("androidx.test:core:1.7.0")
  androidTestImplementation("androidx.test.ext:junit:1.3.0")
  androidTestImplementation("junit:junit:4.13.2")
}

/** The signed release APK at the path the README and the old build.sh used. */
val copyApk = tasks.register("copyApk") {
  val from = layout.buildDirectory.dir("outputs/apk/release")
  val to = layout.buildDirectory.file("visor-frame.apk")
  inputs.dir(from)
  outputs.file(to)
  doLast {
    val apk = from.get().asFile.listFiles { file -> file.extension == "apk" }?.singleOrNull()
      ?: error("No release APK in ${from.get().asFile}")
    apk.copyTo(to.get().asFile, overwrite = true)
    println("Built ${to.get().asFile}")
  }
}

afterEvaluate {
  tasks.named("assembleRelease") { finalizedBy(copyApk) }
}
