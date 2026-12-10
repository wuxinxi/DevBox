export const SAMPLE_R8_MAPPING = `# compiler: R8
# compiler_version: 8.5.35
# min_api: 24
# common_typos_disable
# {"id":"com.android.tools.r8.mapping","version":"2.2"}
com.example.shop.checkout.PaymentException -> a.b.a:
    # {"id":"sourceFile","fileName":"PaymentException.kt"}
    java.lang.String errorCode -> a
com.example.shop.checkout.PriceValidator -> a.b.b:
    # {"id":"sourceFile","fileName":"PriceValidator.kt"}
    1:12:void assertPositive(long):18:29 -> a
com.example.shop.checkout.OrderRepository -> a.b.c:
    # {"id":"sourceFile","fileName":"OrderRepository.kt"}
    com.example.shop.network.ApiClient apiClient -> a
    long lastSubmitAt -> b
    10:18:void com.example.shop.checkout.PriceValidator.assertPositive(long):22:22 -> a
    10:18:void submitOrder(java.lang.String,long):104:112 -> a
    25:38:void handleResponse(int,java.lang.String):142:155 -> b
com.example.shop.ui.CheckoutViewModel -> a.c.d:
    # {"id":"sourceFile","fileName":"CheckoutViewModel.kt"}
    com.example.shop.checkout.OrderRepository repository -> a
    1:9:void onPayClicked(java.lang.String,long):64:72 -> a
    12:20:void refreshCart():91:99 -> b
com.example.shop.ui.CheckoutActivity -> a.c.e:
    # {"id":"sourceFile","fileName":"CheckoutActivity.kt"}
    com.example.shop.ui.CheckoutViewModel viewModel -> c
    1:6:void onCreate$lambda$0(com.example.shop.ui.CheckoutActivity,android.view.View):48:53 -> a
`

export const SAMPLE_OBFUSCATED_STACK = `a.b.a: Order amount must be greater than zero
\tat a.b.c.a(SourceFile:14)
\tat a.c.d.a(SourceFile:5)
\tat a.c.e.a(SourceFile:3)
\tat android.view.View.performClick(View.java:7892)
\tat android.view.View.performClickInternal(View.java:7869)
\tat android.os.Handler.handleCallback(Handler.java:958)
\tat android.os.Looper.loopOnce(Looper.java:205)
Caused by: java.lang.IllegalArgumentException: negative cents=-100
\tat a.b.c.b(SourceFile:30)
\tat a.c.d.b(SourceFile:16)`
