import com.android.build.api.variant.HostTestBuilder
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import javax.inject.Inject

plugins {
  id("com.android.application") version "9.5.3"
  id("org.jetbrains.kotlin.android") version "2.5.0" apply false
}

abstract class RunBunScript : DefaultTask() {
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

fun TaskContainer.registerBunScript(name: String, path: String, output: String) = register<RunBunScript>(name) {
  script.set(file(path))
  // oxlint-disable-next-line visor/comments -- Gradle can't see the script's imports
  // Whole trees rather than the files the script imports today, so a new import can't leave the
  // output stale. bun.lock stands in for the packages it reads, lucide-react's icons among them.
  sources.from(
    path,
    repo.resolve("bun.lock"),
    repo.resolve("packages/design-system/tokens.json"),
    listOf(
      "packages/brand/src",
      "packages/shared/src",
      "packages/frame-shared/src",
      "apps/frame/build",
      "apps/frame/src",
    ).map {
      fileTree(repo.resolve(it)) { exclude("**/*.test.ts", "**/*.test.tsx") }
    },
  )
  bun.set(
    providers.gradleProperty("bun").orElse(providers.environmentVariable("BUN")).orElse("bun"),
  )
  outputDir.set(layout.buildDirectory.dir("generated/$output"))
}

// oxlint-disable-next-line visor/comments -- what the Bun scripts outside Gradle write
// The mascot's pixels, One Dark's colors, the frame's shared rules and its Lucide icons, as Kotlin.
val generateFrameSources = tasks.registerBunScript("generateFrameSources", "tools/generate.ts", "visor")

// oxlint-disable-next-line visor/comments -- what the Bun scripts outside Gradle write
// The web frame's fixture sections and the shared test cases, as JSON.
val generateTestResources =
  tasks.registerBunScript("generateTestResources", "tools/test-resources.ts", "visor-test")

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
        // oxlint-disable-next-line visor/comments -- how GitHub Actions passes secrets
        // GitHub Actions passes a secret that isn't set as an empty variable.
        keyAlias = System.getenv("VISOR_FRAME_KEY_ALIAS").orEmpty().ifEmpty { "frame" }
        keyPassword = System.getenv("VISOR_FRAME_KEY_PASS").orEmpty().ifEmpty { storePassword }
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
      RunBunScript::outputDir,
    )
    variant.hostTests[HostTestBuilder.UNIT_TEST_TYPE]?.sources?.resources?.addGeneratedSourceDirectory(
      generateTestResources,
      RunBunScript::outputDir,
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
  implementation("io.nayuki:qrcodegen:1.8.0")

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
