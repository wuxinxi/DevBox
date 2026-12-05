export const SAMPLE_BEFORE_COMPOSABLES = `restartable skippable scheme("[androidx.compose.ui.UiComposable]") fun TopSearchBar(
  stable query: String
  stable onQueryChange: Function1<String, Unit>
  unused modifier: Modifier? = @static Companion
)
restartable scheme("[androidx.compose.ui.UiComposable]") fun FeedHomeScreen(
  unstable viewModel: FeedViewModel
  unstable products: List<ProductUiModel>
  runtime banners: UiState<List<BannerItem>>
  stable onProductClick: Function1<String, Unit>
  stable onRefresh: Function0<Unit> = @dynamic { ... }
  unused modifier: Modifier? = @static Companion
)
restartable scheme("[androidx.compose.ui.UiComposable]") fun ProductGridCard(
  unstable product: ProductUiModel
  stable onAddCart: Function1<String, Unit>
  stable isFavorite: Boolean = @static false
  stable cardColors: CardColors = @dynamic CardDefaults.cardColors()
  unused modifier: Modifier? = @static Companion
)
restartable scheme("[androidx.compose.ui.UiComposable]") fun ProductTagRow(
  unstable tags: List<String>
  stable maxCount: Int = @static 3
)
restartable skippable scheme("[androidx.compose.ui.UiComposable]") fun PriceLabel(
  stable priceCents: Long
  stable originalPriceCents: Long? = @static null
  stable currency: String = @static "¥"
)
restartable scheme("[androidx.compose.ui.UiComposable]") fun CartCheckoutBar(
  unstable summary: CheckoutSummaryState
  unstable updatedAt: LocalDateTime
  stable onCheckout: Function0<Unit>
)
restartable skippable scheme("[androidx.compose.ui.UiComposable]") fun EmptyPlaceholder(
  stable title: String
  stable subtitle: String
  stable onRetry: Function0<Unit>? = @static null
)
restartable scheme("[androidx.compose.ui.UiComposable]") fun OrderTimelineItem(
  unstable node: OrderNode
  stable isLast: Boolean
)
restartable skippable scheme("[androidx.compose.ui.UiComposable]") fun UserAvatar(
  stable avatarUrl: String
  stable sizeDp: Int = @static 40
)
inline scheme("[androidx.compose.ui.UiComposable]") fun SectionContainer(
  stable title: String
  stable content: Function2<Composer, Int, Unit>
)`

export const SAMPLE_BEFORE_CLASSES = `unstable class ProductUiModel {
  stable val id: String
  stable val title: String
  stable val priceCents: Long
  unstable val tags: List<String>
  stable var expanded: Boolean
  <runtime stability> = Unstable
}
unstable class CartUiState {
  unstable val items: MutableList<ProductUiModel>
  stable var totalCents: Long
  stable val couponCode: String?
  <runtime stability> = Unstable
}
unstable class CheckoutSummaryState {
  unstable val cart: CartUiState
  stable val canSubmit: Boolean
  <runtime stability> = Unstable
}
unstable class OrderNode {
  stable val status: String
  unstable val timestamp: LocalDateTime
  stable val description: String
  <runtime stability> = Unstable
}
unstable class FeedViewModel {
  unstable val repository: FeedRepository
  stable val uiState: StateFlow<CartUiState>
  <runtime stability> = Unstable
}
runtime class UiState {
  runtime val data: T
  stable val isLoading: Boolean
  <runtime stability> = Parameter(T)
}
stable class BannerItem {
  stable val id: String
  stable val imageUrl: String
  stable val deepLink: String
  <runtime stability> = Stable
}`

export const SAMPLE_AFTER_COMPOSABLES = `restartable skippable scheme("[androidx.compose.ui.UiComposable]") fun TopSearchBar(
  stable query: String
  stable onQueryChange: Function1<String, Unit>
  unused modifier: Modifier? = @static Companion
)
restartable skippable scheme("[androidx.compose.ui.UiComposable]") fun FeedHomeScreen(
  stable products: ImmutableList<ProductUiModel>
  stable banners: ImmutableList<BannerItem>
  stable onProductClick: Function1<String, Unit>
  stable onRefresh: Function0<Unit>
  unused modifier: Modifier? = @static Companion
)
restartable skippable scheme("[androidx.compose.ui.UiComposable]") fun ProductGridCard(
  stable product: ProductUiModel
  stable onAddCart: Function1<String, Unit>
  stable isFavorite: Boolean = @static false
  unused modifier: Modifier? = @static Companion
)
restartable skippable scheme("[androidx.compose.ui.UiComposable]") fun ProductTagRow(
  stable tags: ImmutableList<String>
  stable maxCount: Int = @static 3
)
restartable skippable scheme("[androidx.compose.ui.UiComposable]") fun PriceLabel(
  stable priceCents: Long
  stable originalPriceCents: Long? = @static null
  stable currency: String = @static "¥"
)
restartable skippable scheme("[androidx.compose.ui.UiComposable]") fun CartCheckoutBar(
  stable cartState: CartUiState
  stable updatedAt: LocalDateTime
  stable onCheckout: Function0<Unit>
)
restartable skippable scheme("[androidx.compose.ui.UiComposable]") fun EmptyPlaceholder(
  stable title: String
  stable subtitle: String
  stable onRetry: Function0<Unit>? = @static null
)
restartable scheme("[androidx.compose.ui.UiComposable]") fun OrderTimelineItem(
  unstable node: OrderNode
  stable isLast: Boolean
)
restartable skippable scheme("[androidx.compose.ui.UiComposable]") fun UserAvatar(
  stable avatarUrl: String
  stable sizeDp: Int = @static 40
)
inline scheme("[androidx.compose.ui.UiComposable]") fun SectionContainer(
  stable title: String
  stable content: Function2<Composer, Int, Unit>
)`

export const SAMPLE_AFTER_CLASSES = `stable class ProductUiModel {
  stable val id: String
  stable val title: String
  stable val priceCents: Long
  stable val tags: ImmutableList<String>
  stable val expanded: Boolean
  <runtime stability> = Stable
}
stable class CartUiState {
  stable val items: ImmutableList<ProductUiModel>
  stable val totalCents: Long
  stable val couponCode: String?
  <runtime stability> = Stable
}
unstable class OrderNode {
  stable val status: String
  unstable val timestamp: LocalDateTime
  stable val description: String
  <runtime stability> = Unstable
}
stable class BannerItem {
  stable val id: String
  stable val imageUrl: String
  stable val deepLink: String
  <runtime stability> = Stable
}`

export const SAMPLE_BEFORE_CSV = `package,name,composable,skippable,restartable,readonly,inline,isLambda,hasDefaults,defaultsGroup,groups,calls
com.example.shop.ui,TopSearchBar,1,1,1,0,0,0,1,0,6,9
com.example.shop.ui,FeedHomeScreen,1,0,1,0,0,0,1,1,28,42
com.example.shop.ui,ProductGridCard,1,0,1,0,0,0,1,1,14,19
com.example.shop.ui,ProductTagRow,1,0,1,0,0,0,1,0,5,7
com.example.shop.ui,PriceLabel,1,1,1,0,0,0,1,0,3,4
com.example.shop.ui,CartCheckoutBar,1,0,1,0,0,0,0,0,22,31
com.example.shop.ui,EmptyPlaceholder,1,1,1,0,0,0,1,0,4,6
com.example.shop.ui,OrderTimelineItem,1,0,1,0,0,0,0,0,8,11
com.example.shop.ui,UserAvatar,1,1,1,0,0,0,1,0,2,3
com.example.shop.ui,SectionContainer,1,0,0,0,1,0,0,0,3,5`

export const GRADLE_ROOT_MULTIMODULE_SNIPPET = `// 根目录 build.gradle.kts（无需引入插件 import，兼容 build-logic / Kotlin 2.0+）
subprojects {
    // 仅对启用了 Compose Compiler 插件的模块生效，不影响纯 Kotlin / Java 模块
    plugins.withId("org.jetbrains.kotlin.plugin.compose") {
        // 按需通过 -PcomposeCompilerReports=true 开启，平时开发不拖慢编译
        if (providers.gradleProperty("composeCompilerReports").orNull == "true") {
            val moduleDir = project.path.removePrefix(":").replace(":", "_")
            val outDir = rootProject.layout.buildDirectory.dir("compose_compiler/\$moduleDir")
            extensions.findByName("composeCompiler")?.let { ext ->
                @Suppress("UNCHECKED_CAST")
                (ext.javaClass.getMethod("getReportsDestination").invoke(ext) as org.gradle.api.file.DirectoryProperty).set(outDir)
                @Suppress("UNCHECKED_CAST")
                (ext.javaClass.getMethod("getMetricsDestination").invoke(ext) as org.gradle.api.file.DirectoryProperty).set(outDir)
                println("[ComposeReport] \${project.path} -> \${outDir.get().asFile.absolutePath}")
            }
        }
    }
}

// 运行全量编译生成报告（请换成你的 Release 变体，例如 assembleSitRelease）：
// ./gradlew assembleSitRelease -PcomposeCompilerReports=true --rerun-tasks
//
// 生成完成后，直接把根目录的 build/compose_compiler/ 整个文件夹拖进本工具即可全 App 汇总分析！`

export const GRADLE_KOTLIN2_SNIPPET = `// 单模块 app/build.gradle.kts (Kotlin 2.0+ Compose Compiler Gradle Plugin)
composeCompiler {
    reportsDestination = layout.buildDirectory.dir("compose_compiler")
    metricsDestination = layout.buildDirectory.dir("compose_compiler")
    // 可选：声明外部不可变类白名单（如 java.time.*）
    stabilityConfigurationFiles.add(
        rootProject.layout.projectDirectory.file("compose_compiler_config.conf")
    )
}

// 运行 Release 编译生成报告（在 app/build/compose_compiler/ 下）
// ./gradlew :app:assembleRelease -PenableComposeCompilerReports=true`

export const GRADLE_KOTLIN19_SNIPPET = `// app/build.gradle.kts (Kotlin 1.9 及更早版本)
tasks.withType<org.jetbrains.kotlin.gradle.tasks.KotlinCompile>().configureEach {
    compilerOptions {
        val outDir = layout.buildDirectory.dir("compose_compiler").get().asFile.absolutePath
        freeCompilerArgs.addAll(
            "-P", "plugin:androidx.compose.compiler.plugins.kotlin:reportsDestination=$outDir",
            "-P", "plugin:androidx.compose.compiler.plugins.kotlin:metricsDestination=$outDir"
        )
    }
}`
