// The headers of ESP-IDF, as a program includes them: FreeRTOS, the drivers and the registers of the pins. Many drivers are
// written here in C over a few functions of the machine (those that start with two underscores), so that a structure is read
// by its names and never by where its fields fall.
import {headers as common,sources as shared} from '../c/library.mjs';

const list=(names,run)=>names.map(run).join('\n')+'\n',numbered=(prefix,n,from=0)=>Array.from({length:n},(_,i)=>`${prefix}${i+from}=${i+from}`).join(',');
const base={
...common,
'esp_err.h':`#include <stdint.h>
#include <stdio.h>
#include <stddef.h>
#include <stdbool.h>
#include <assert.h>
typedef int esp_err_t;
#define ESP_OK 0
#define ESP_FAIL -1
#define ESP_ERR_NO_MEM 0x101
#define ESP_ERR_INVALID_ARG 0x102
#define ESP_ERR_INVALID_STATE 0x103
#define ESP_ERR_INVALID_SIZE 0x104
#define ESP_ERR_NOT_FOUND 0x105
#define ESP_ERR_NOT_SUPPORTED 0x106
#define ESP_ERR_TIMEOUT 0x107
#define ESP_ERR_INVALID_RESPONSE 0x108
#define ESP_ERR_INVALID_CRC 0x109
#define ESP_ERR_INVALID_VERSION 0x10A
#define ESP_ERR_NOT_FINISHED 0x10C
#define ESP_ERR_NOT_ALLOWED 0x10D
const char*esp_err_to_name(esp_err_t e); void __check(esp_err_t e,const char*x,int line,int stops);
#define ESP_ERROR_CHECK(x) __check((x),#x,__LINE__,1)
#define ESP_ERROR_CHECK_WITHOUT_ABORT(x) __check((x),#x,__LINE__,0)
`,
'esp_check.h':`#include <esp_err.h>
#include <esp_log.h>
#define ESP_RETURN_ON_ERROR(x,tag,fmt,...) do{esp_err_t __r=(x);if(__r!=ESP_OK){ESP_LOGE(tag,"%s(%d): " fmt,__func__,__LINE__,##__VA_ARGS__);return __r;}}while(0)
#define ESP_RETURN_ON_FALSE(a,err,tag,fmt,...) do{if(!(a)){ESP_LOGE(tag,"%s(%d): " fmt,__func__,__LINE__,##__VA_ARGS__);return err;}}while(0)
#define ESP_GOTO_ON_ERROR(x,label,tag,fmt,...) do{esp_err_t __r=(x);if(__r!=ESP_OK){ESP_LOGE(tag,"%s(%d): " fmt,__func__,__LINE__,##__VA_ARGS__);ret=__r;goto label;}}while(0)
#define ESP_GOTO_ON_FALSE(a,err,label,tag,fmt,...) do{if(!(a)){ESP_LOGE(tag,"%s(%d): " fmt,__func__,__LINE__,##__VA_ARGS__);ret=err;goto label;}}while(0)
`,
'esp_log.h':`#include <esp_err.h>
#include <stdarg.h>
#include <inttypes.h>
typedef enum{ESP_LOG_NONE,ESP_LOG_ERROR,ESP_LOG_WARN,ESP_LOG_INFO,ESP_LOG_DEBUG,ESP_LOG_VERBOSE}esp_log_level_t;
void esp_log_level_set(const char*tag,esp_log_level_t l); uint32_t esp_log_timestamp(void); void esp_log_write(esp_log_level_t l,const char*tag,const char*f,...); void __log(int l,const char*tag,const char*f,...); void __log_bytes(int l,const char*tag,const void*p,int n,int how);
#define ESP_LOGE(tag,f,...) __log(1,tag,f,##__VA_ARGS__)
#define ESP_LOGW(tag,f,...) __log(2,tag,f,##__VA_ARGS__)
#define ESP_LOGI(tag,f,...) __log(3,tag,f,##__VA_ARGS__)
#define ESP_LOGD(tag,f,...) __log(4,tag,f,##__VA_ARGS__)
#define ESP_LOGV(tag,f,...) __log(5,tag,f,##__VA_ARGS__)
#define ESP_LOG_LEVEL(l,tag,f,...) __log(l,tag,f,##__VA_ARGS__)
#define ESP_LOG_LEVEL_LOCAL(l,tag,f,...) __log(l,tag,f,##__VA_ARGS__)
#define ESP_EARLY_LOGE ESP_LOGE
#define ESP_EARLY_LOGW ESP_LOGW
#define ESP_EARLY_LOGI ESP_LOGI
#define ESP_DRAM_LOGE ESP_LOGE
#define ESP_DRAM_LOGW ESP_LOGW
#define ESP_DRAM_LOGI ESP_LOGI
#define ESP_LOG_BUFFER_HEX(tag,p,n) __log_bytes(3,tag,p,n,0)
#define ESP_LOG_BUFFER_HEX_LEVEL(tag,p,n,l) __log_bytes(l,tag,p,n,0)
#define ESP_LOG_BUFFER_CHAR(tag,p,n) __log_bytes(3,tag,p,n,1)
#define ESP_LOG_BUFFER_CHAR_LEVEL(tag,p,n,l) __log_bytes(l,tag,p,n,1)
#define ESP_LOG_BUFFER_HEXDUMP(tag,p,n,l) __log_bytes(l,tag,p,n,2)
`,
'esp_attr.h':`#define IRAM_ATTR
#define DRAM_ATTR
#define WORD_ALIGNED_ATTR
#define DMA_ATTR
#define EXT_RAM_ATTR
#define EXT_RAM_BSS_ATTR
#define FORCE_INLINE_ATTR static inline
#define NOINLINE_ATTR
#define __NOINIT_ATTR
#define RTC_IRAM_ATTR
#define RTC_DATA_ATTR __attribute__((section(".rtc.data")))
#define RTC_RODATA_ATTR __attribute__((section(".rtc.rodata")))
#define RTC_NOINIT_ATTR __attribute__((section(".rtc_noinit")))
#define RTC_FAST_ATTR __attribute__((section(".rtc.force_fast")))
#define RTC_SLOW_ATTR __attribute__((section(".rtc.force_slow")))
`,
'esp_bit_defs.h':list(Array.from({length:32},(_,i)=>i),i=>`#define BIT${i} 0x${(2**i).toString(16).padStart(8,'0')}U`)+`#define BIT(n) (1UL << (n))
#define BIT64(n) (1ULL << (n))
`,
'esp_system.h':`#include <esp_err.h>
#include <esp_bit_defs.h>
#include <esp_attr.h>
#include <esp_random.h>
#include <esp_chip_info.h>
typedef enum{ESP_RST_UNKNOWN,ESP_RST_POWERON,ESP_RST_EXT,ESP_RST_SW,ESP_RST_PANIC,ESP_RST_INT_WDT,ESP_RST_TASK_WDT,ESP_RST_WDT,ESP_RST_DEEPSLEEP,ESP_RST_BROWNOUT,ESP_RST_SDIO}esp_reset_reason_t;
void esp_restart(void); void esp_system_abort(const char*t); esp_reset_reason_t esp_reset_reason(void); uint32_t esp_get_free_heap_size(void); uint32_t esp_get_free_internal_heap_size(void); uint32_t esp_get_minimum_free_heap_size(void); const char*esp_get_idf_version(void);
`,
'esp_idf_version.h':`#define ESP_IDF_VERSION_MAJOR 5
#define ESP_IDF_VERSION_MINOR 3
#define ESP_IDF_VERSION_PATCH 0
#define ESP_IDF_VERSION_VAL(a,b,c) (((a) << 16) | ((b) << 8) | (c))
#define ESP_IDF_VERSION ESP_IDF_VERSION_VAL(5,3,0)
const char*esp_get_idf_version(void);
`,
'esp_random.h':`#include <stdint.h>
#include <stddef.h>
uint32_t esp_random(void); void esp_fill_random(void*p,size_t n);
`,
'esp_heap_caps.h':`#include <stdint.h>
#include <stddef.h>
#define MALLOC_CAP_8BIT 4
#define MALLOC_CAP_32BIT 2
#define MALLOC_CAP_DMA 8
#define MALLOC_CAP_SPIRAM 1024
#define MALLOC_CAP_INTERNAL 2048
#define MALLOC_CAP_DEFAULT 4096
void*malloc(size_t n); void*calloc(size_t n,size_t s); void free(void*p); uint32_t esp_get_free_heap_size(void);
#define heap_caps_malloc(n,c) malloc(n)
#define heap_caps_calloc(n,s,c) calloc(n,s)
#define heap_caps_free(p) free(p)
#define heap_caps_get_free_size(c) ((size_t)esp_get_free_heap_size())
#define heap_caps_get_largest_free_block(c) ((size_t)esp_get_free_heap_size())
`,
'esp_rom_sys.h':`#include <stdint.h>
void esp_rom_delay_us(uint32_t us); int esp_rom_printf(const char*f,...);
`,
'rom/ets_sys.h':`#include <esp_rom_sys.h>
#define ets_delay_us(n) esp_rom_delay_us(n)
#define ets_printf esp_rom_printf
#define esp_rom_get_cpu_ticks_per_us() 160
`,
'esp_cpu.h':`#include <stdint.h>
typedef uint32_t esp_cpu_cycle_count_t; esp_cpu_cycle_count_t esp_cpu_get_cycle_count(void);
#define esp_cpu_get_ccount esp_cpu_get_cycle_count
#define esp_cpu_get_core_id() 0
`,
'esp_task_wdt.h':`#include <esp_err.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
typedef struct{uint32_t timeout_ms;uint32_t idle_core_mask;bool trigger_panic;}esp_task_wdt_config_t; typedef struct __wdt_user*esp_task_wdt_user_handle_t;
esp_err_t __wdt(int what,uint32_t ms);
#define esp_task_wdt_init(...) __wdt(0,0)
#define esp_task_wdt_reconfigure(c) __wdt(0,0)
#define esp_task_wdt_deinit() __wdt(0,0)
#define esp_task_wdt_add(h) __wdt(1,0)
#define esp_task_wdt_reset() __wdt(2,0)
#define esp_task_wdt_delete(h) __wdt(3,0)
#define esp_task_wdt_status(h) ESP_OK
`,
'esp_timer.h':`#include <esp_err.h>
typedef struct esp_timer*esp_timer_handle_t; typedef void(*esp_timer_cb_t)(void*arg); typedef enum{ESP_TIMER_TASK,ESP_TIMER_ISR,ESP_TIMER_MAX}esp_timer_dispatch_t;
typedef struct{esp_timer_cb_t callback;void*arg;esp_timer_dispatch_t dispatch_method;const char*name;bool skip_unhandled_events;}esp_timer_create_args_t;
esp_err_t esp_timer_create(const esp_timer_create_args_t*c,esp_timer_handle_t*out); esp_timer_handle_t __esp_timer(esp_timer_cb_t f,void*arg,int isr);
esp_err_t esp_timer_start_once(esp_timer_handle_t t,uint64_t us); esp_err_t esp_timer_start_periodic(esp_timer_handle_t t,uint64_t us); esp_err_t esp_timer_restart(esp_timer_handle_t t,uint64_t us); esp_err_t esp_timer_stop(esp_timer_handle_t t); esp_err_t esp_timer_delete(esp_timer_handle_t t); bool esp_timer_is_active(esp_timer_handle_t t); int64_t esp_timer_get_time(void); int64_t esp_timer_get_next_alarm(void);
#define esp_timer_init() ESP_OK
#define esp_timer_early_init() ESP_OK
`,
'esp_sleep.h':`#include <esp_err.h>
#include <driver/gpio.h>
typedef enum{ESP_SLEEP_WAKEUP_UNDEFINED,ESP_SLEEP_WAKEUP_ALL,ESP_SLEEP_WAKEUP_EXT0,ESP_SLEEP_WAKEUP_EXT1,ESP_SLEEP_WAKEUP_TIMER,ESP_SLEEP_WAKEUP_TOUCHPAD,ESP_SLEEP_WAKEUP_ULP,ESP_SLEEP_WAKEUP_GPIO,ESP_SLEEP_WAKEUP_UART}esp_sleep_source_t; typedef esp_sleep_source_t esp_sleep_wakeup_cause_t;
typedef enum{ESP_EXT1_WAKEUP_ALL_LOW,ESP_EXT1_WAKEUP_ANY_HIGH}esp_sleep_ext1_wakeup_mode_t; typedef enum{ESP_GPIO_WAKEUP_GPIO_LOW,ESP_GPIO_WAKEUP_GPIO_HIGH}esp_deepsleep_gpio_wake_up_mode_t; typedef enum{ESP_PD_DOMAIN_RTC_PERIPH}esp_sleep_pd_domain_t; typedef enum{ESP_PD_OPTION_OFF,ESP_PD_OPTION_ON,ESP_PD_OPTION_AUTO}esp_sleep_pd_option_t;
#define ESP_EXT1_WAKEUP_ANY_LOW ESP_EXT1_WAKEUP_ALL_LOW
esp_err_t __wake_by(int source,uint64_t what,int level); void __sleep(int deep); int __woken_by(void); uint64_t __woken_pins(void);
#define esp_sleep_enable_timer_wakeup(us) __wake_by(4,us,0)
#define esp_sleep_enable_ext0_wakeup(pin,level) __wake_by(2,1ULL<<(pin),level)
#define esp_sleep_enable_ext1_wakeup(mask,mode) __wake_by(3,mask,mode)
#define esp_sleep_enable_ext1_wakeup_io(mask,mode) __wake_by(3,mask,mode)
#define esp_deep_sleep_enable_gpio_wakeup(mask,mode) __wake_by(7,mask,mode)
#define esp_sleep_enable_gpio_wakeup() __wake_by(7,0,-1)
#define esp_sleep_disable_wakeup_source(s) __wake_by(s,0,-2)
#define esp_sleep_pd_config(d,o) ESP_OK
#define esp_sleep_config_gpio_isolate() ((void)0)
#define esp_sleep_get_wakeup_cause() ((esp_sleep_wakeup_cause_t)__woken_by())
#define esp_sleep_get_ext1_wakeup_status() __woken_pins()
#define esp_sleep_get_gpio_wakeup_status() __woken_pins()
#define esp_deep_sleep_start() __sleep(1)
#define esp_deep_sleep(us) do{__wake_by(4,us,0);__sleep(1);}while(0)
esp_err_t esp_light_sleep_start(void);
`,
'freertos/FreeRTOS.h':`#include <sdkconfig.h>
#include <stdint.h>
#include <stddef.h>
#include <stdbool.h>
#include <esp_err.h>
#include <esp_attr.h>
#include <esp_bit_defs.h>
#include <esp_timer.h>
#include <esp_system.h>
#include <esp_rom_sys.h>
#include <esp_heap_caps.h>
#include <esp_idf_version.h>
typedef int BaseType_t; typedef unsigned int UBaseType_t; typedef uint32_t TickType_t; typedef uint8_t StackType_t; typedef uint32_t EventBits_t; typedef struct{uint32_t owner;uint32_t count;}portMUX_TYPE; typedef portMUX_TYPE spinlock_t;
typedef struct{uint32_t __x[90];}StaticTask_t; typedef struct{uint32_t __x[21];}StaticQueue_t; typedef StaticQueue_t StaticSemaphore_t; typedef struct{uint32_t __x[11];}StaticTimer_t; typedef struct{uint32_t __x[8];}StaticEventGroup_t;
typedef struct tskTaskControlBlock*TaskHandle_t; typedef struct QueueDefinition*QueueHandle_t; typedef QueueHandle_t SemaphoreHandle_t; typedef struct EventGroupDef_t*EventGroupHandle_t; typedef struct tmrTimerControl*TimerHandle_t; typedef TaskHandle_t xTaskHandle; typedef QueueHandle_t xQueueHandle; typedef SemaphoreHandle_t xSemaphoreHandle; typedef TimerHandle_t xTimerHandle; typedef TickType_t portTickType;
typedef void(*TaskFunction_t)(void*); typedef void(*TimerCallbackFunction_t)(TimerHandle_t);
#define pdFALSE 0
#define pdTRUE 1
#define pdFAIL 0
#define pdPASS 1
#define errQUEUE_FULL 0
#define errQUEUE_EMPTY 0
#define errCOULD_NOT_ALLOCATE_REQUIRED_MEMORY (-1)
#define configTICK_RATE_HZ 100
#define configMAX_PRIORITIES 25
#define configMINIMAL_STACK_SIZE 1536
#define configMAX_TASK_NAME_LEN 16
#define configASSERT(x) assert(x)
#define portMAX_DELAY 0xffffffffUL
#define portTICK_PERIOD_MS ((TickType_t)1000/configTICK_RATE_HZ)
#define portTICK_RATE_MS portTICK_PERIOD_MS
#define pdMS_TO_TICKS(ms) ((TickType_t)(((TickType_t)(ms)*(TickType_t)configTICK_RATE_HZ)/(TickType_t)1000U))
#define pdTICKS_TO_MS(t) ((TickType_t)(((uint64_t)(t)*1000ULL)/configTICK_RATE_HZ))
#define PRO_CPU_NUM 0
#define APP_CPU_NUM 1
#define tskNO_AFFINITY 0x7FFFFFFF
#define tskIDLE_PRIORITY 0
#define portMUX_INITIALIZER_UNLOCKED {0xB33FFFFFUL,0}
#define portMUX_INITIALIZE(m) do{(m)->owner=0xB33FFFFFUL;(m)->count=0;}while(0)
#define spinlock_initialize(m) portMUX_INITIALIZE(m)
void __lock(int by); void __yield(void); void __yield_isr(int n,...); int __in_isr(void); TickType_t xTaskGetTickCount(void);
#define portENTER_CRITICAL(...) __lock(1)
#define portEXIT_CRITICAL(...) __lock(-1)
#define portENTER_CRITICAL_ISR(...) __lock(1)
#define portEXIT_CRITICAL_ISR(...) __lock(-1)
#define portENTER_CRITICAL_SAFE(...) __lock(1)
#define portEXIT_CRITICAL_SAFE(...) __lock(-1)
#define taskENTER_CRITICAL(...) __lock(1)
#define taskEXIT_CRITICAL(...) __lock(-1)
#define taskENTER_CRITICAL_ISR(...) __lock(1)
#define taskEXIT_CRITICAL_ISR(...) __lock(-1)
#define taskENTER_CRITICAL_FROM_ISR(...) (__lock(1),0)
#define taskEXIT_CRITICAL_FROM_ISR(...) __lock(-1)
#define portDISABLE_INTERRUPTS() __lock(1)
#define portENABLE_INTERRUPTS() __lock(0)
#define taskDISABLE_INTERRUPTS() __lock(1)
#define taskENABLE_INTERRUPTS() __lock(0)
#define portYIELD() __yield()
#define taskYIELD() __yield()
#define vPortYield() __yield()
#define portYIELD_FROM_ISR(...) __yield_isr(0,##__VA_ARGS__)
#define portEND_SWITCHING_ISR(x) __yield_isr(0,x)
#define xPortInIsrContext() __in_isr()
#define xPortGetCoreID() 0
#define xPortGetFreeHeapSize() ((size_t)esp_get_free_heap_size())
uint32_t esp_get_free_heap_size(void); void*malloc(size_t n); void free(void*p);
#define pvPortMalloc(n) malloc(n)
#define vPortFree(p) free(p)
`,
'freertos/task.h':`#include <freertos/FreeRTOS.h>
typedef enum{eRunning,eReady,eBlocked,eSuspended,eDeleted,eInvalid}eTaskState; typedef enum{eNoAction,eSetBits,eIncrement,eSetValueWithOverwrite,eSetValueWithoutOverwrite}eNotifyAction;
BaseType_t __task(TaskFunction_t f,const char*name,uint32_t stack,void*arg,UBaseType_t prio,TaskHandle_t*out,int core);
#define xTaskCreate(f,name,stack,arg,prio,out) __task(f,name,stack,arg,prio,out,-1)
#define xTaskCreatePinnedToCore(f,name,stack,arg,prio,out,core) __task(f,name,stack,arg,prio,out,core)
TaskHandle_t __task_static(TaskFunction_t f,const char*name,uint32_t stack,void*arg,UBaseType_t prio);
#define xTaskCreateStatic(f,name,stack,arg,prio,m,t) ((void)(m),(void)(t),__task_static(f,name,stack,arg,prio))
#define xTaskCreateStaticPinnedToCore(f,name,stack,arg,prio,m,t,core) ((void)(m),(void)(t),__task_static(f,name,stack,arg,prio))
void vTaskDelete(TaskHandle_t t); void vTaskDelay(TickType_t n); BaseType_t xTaskDelayUntil(TickType_t*last,TickType_t n); void vTaskSuspend(TaskHandle_t t); void vTaskResume(TaskHandle_t t); BaseType_t xTaskResumeFromISR(TaskHandle_t t); void vTaskPrioritySet(TaskHandle_t t,UBaseType_t p); UBaseType_t uxTaskPriorityGet(TaskHandle_t t); eTaskState eTaskGetState(TaskHandle_t t);
TaskHandle_t xTaskGetCurrentTaskHandle(void); TaskHandle_t xTaskGetHandle(const char*name); char*pcTaskGetName(TaskHandle_t t); UBaseType_t uxTaskGetStackHighWaterMark(TaskHandle_t t); UBaseType_t uxTaskGetNumberOfTasks(void); void vTaskSuspendAll(void); BaseType_t xTaskResumeAll(void);
#define vTaskDelayUntil(l,n) ((void)xTaskDelayUntil(l,n))
#define xTaskGetTickCountFromISR xTaskGetTickCount
#define pcTaskGetTaskName pcTaskGetName
#define xTaskGetSchedulerState() 2
#define taskSCHEDULER_NOT_STARTED 1
#define taskSCHEDULER_RUNNING 2
#define taskSCHEDULER_SUSPENDED 0
BaseType_t __notify(TaskHandle_t t,uint32_t v,int how,uint32_t*old,BaseType_t*woken,int isr); uint32_t ulTaskNotifyTake(BaseType_t clear,TickType_t n); BaseType_t xTaskNotifyWait(uint32_t in,uint32_t out,uint32_t*v,TickType_t n); BaseType_t xTaskNotifyStateClear(TaskHandle_t t); uint32_t ulTaskNotifyValueClear(TaskHandle_t t,uint32_t bits);
#define xTaskNotifyGive(t) __notify(t,0,eIncrement,0,0,0)
#define vTaskNotifyGiveFromISR(t,w) ((void)__notify(t,0,eIncrement,0,w,1))
#define xTaskNotify(t,v,how) __notify(t,v,how,0,0,0)
#define xTaskNotifyAndQuery(t,v,how,old) __notify(t,v,how,old,0,0)
#define xTaskNotifyFromISR(t,v,how,w) __notify(t,v,how,0,w,1)
`,
'freertos/queue.h':`#include <freertos/task.h>
QueueHandle_t xQueueCreate(UBaseType_t n,UBaseType_t size); BaseType_t __queue_send(QueueHandle_t q,const void*item,TickType_t n,int how,BaseType_t*woken,int isr); BaseType_t __queue_receive(QueueHandle_t q,void*to,TickType_t n,int peek,BaseType_t*woken,int isr); UBaseType_t uxQueueMessagesWaiting(QueueHandle_t q); UBaseType_t uxQueueSpacesAvailable(QueueHandle_t q); BaseType_t xQueueReset(QueueHandle_t q); void vQueueDelete(QueueHandle_t q);
#define xQueueCreateStatic(n,size,m,q) ((void)(m),(void)(q),xQueueCreate(n,size))
#define xQueueSend(q,i,n) __queue_send(q,i,n,0,0,0)
#define xQueueSendToBack(q,i,n) __queue_send(q,i,n,0,0,0)
#define xQueueSendToFront(q,i,n) __queue_send(q,i,n,1,0,0)
#define xQueueOverwrite(q,i) __queue_send(q,i,0,2,0,0)
#define xQueueSendFromISR(q,i,w) __queue_send(q,i,0,0,w,1)
#define xQueueSendToBackFromISR(q,i,w) __queue_send(q,i,0,0,w,1)
#define xQueueSendToFrontFromISR(q,i,w) __queue_send(q,i,0,1,w,1)
#define xQueueOverwriteFromISR(q,i,w) __queue_send(q,i,0,2,w,1)
#define xQueueReceive(q,p,n) __queue_receive(q,p,n,0,0,0)
#define xQueuePeek(q,p,n) __queue_receive(q,p,n,1,0,0)
#define xQueueReceiveFromISR(q,p,w) __queue_receive(q,p,0,0,w,1)
#define xQueuePeekFromISR(q,p) __queue_receive(q,p,0,1,0,1)
#define uxQueueMessagesWaitingFromISR(q) uxQueueMessagesWaiting(q)
#define xQueueIsQueueFullFromISR(q) (uxQueueSpacesAvailable(q)==0)
#define xQueueIsQueueEmptyFromISR(q) (uxQueueMessagesWaiting(q)==0)
`,
'freertos/semphr.h':`#include <freertos/queue.h>
SemaphoreHandle_t __semaphore(int most,int count,int mutex); BaseType_t __semaphore_take(SemaphoreHandle_t s,TickType_t n,int recursive,BaseType_t*woken,int isr); BaseType_t __semaphore_give(SemaphoreHandle_t s,int recursive,BaseType_t*woken,int isr); TaskHandle_t xSemaphoreGetMutexHolder(SemaphoreHandle_t s);
#define xSemaphoreCreateBinary() __semaphore(1,0,0)
#define xSemaphoreCreateCounting(most,first) __semaphore(most,first,0)
#define xSemaphoreCreateMutex() __semaphore(1,1,1)
#define xSemaphoreCreateRecursiveMutex() __semaphore(1,1,2)
#define xSemaphoreCreateBinaryStatic(m) ((void)(m),__semaphore(1,0,0))
#define xSemaphoreCreateMutexStatic(m) ((void)(m),__semaphore(1,1,1))
#define xSemaphoreCreateCountingStatic(most,first,m) ((void)(m),__semaphore(most,first,0))
#define vSemaphoreCreateBinary(s) do{s=__semaphore(1,1,0);}while(0)
#define xSemaphoreTake(s,n) __semaphore_take(s,n,0,0,0)
#define xSemaphoreGive(s) __semaphore_give(s,0,0,0)
#define xSemaphoreTakeRecursive(s,n) __semaphore_take(s,n,1,0,0)
#define xSemaphoreGiveRecursive(s) __semaphore_give(s,1,0,0)
#define xSemaphoreTakeFromISR(s,w) __semaphore_take(s,0,0,w,1)
#define xSemaphoreGiveFromISR(s,w) __semaphore_give(s,0,w,1)
#define uxSemaphoreGetCount(s) uxQueueMessagesWaiting(s)
#define vSemaphoreDelete(s) vQueueDelete(s)
`,
'freertos/event_groups.h':`#include <freertos/task.h>
EventGroupHandle_t xEventGroupCreate(void); EventBits_t __group_set(EventGroupHandle_t g,EventBits_t on,EventBits_t off,BaseType_t*woken,int isr); EventBits_t xEventGroupWaitBits(EventGroupHandle_t g,EventBits_t bits,BaseType_t clear,BaseType_t all,TickType_t n); void vEventGroupDelete(EventGroupHandle_t g);
#define xEventGroupCreateStatic(m) ((void)(m),xEventGroupCreate())
#define xEventGroupSetBits(g,b) __group_set(g,b,0,0,0)
#define xEventGroupClearBits(g,b) __group_set(g,0,b,0,0)
#define xEventGroupGetBits(g) __group_set(g,0,0,0,0)
#define xEventGroupGetBitsFromISR(g) __group_set(g,0,0,0,1)
#define xEventGroupSetBitsFromISR(g,b,w) (__group_set(g,b,0,w,1),pdPASS)
#define xEventGroupClearBitsFromISR(g,b) (__group_set(g,0,b,0,1),pdPASS)
`,
'freertos/timers.h':`#include <freertos/task.h>
TimerHandle_t xTimerCreate(const char*name,TickType_t period,BaseType_t reload,void*id,TimerCallbackFunction_t f); BaseType_t __timer_do(TimerHandle_t t,int what,TickType_t period); void*pvTimerGetTimerID(TimerHandle_t t); void vTimerSetTimerID(TimerHandle_t t,void*id); const char*pcTimerGetName(TimerHandle_t t); TickType_t xTimerGetPeriod(TimerHandle_t t);
#define xTimerCreateStatic(name,period,reload,id,f,m) ((void)(m),xTimerCreate(name,period,reload,id,f))
#define xTimerStart(t,n) __timer_do(t,1,0)
#define xTimerReset(t,n) __timer_do(t,1,0)
#define xTimerStop(t,n) __timer_do(t,0,0)
#define xTimerChangePeriod(t,p,n) __timer_do(t,2,p)
#define xTimerDelete(t,n) __timer_do(t,3,0)
#define xTimerIsTimerActive(t) __timer_do(t,4,0)
#define xTimerStartFromISR(t,w) __timer_do(t,1,0)
#define xTimerResetFromISR(t,w) __timer_do(t,1,0)
#define xTimerStopFromISR(t,w) __timer_do(t,0,0)
#define xTimerChangePeriodFromISR(t,p,w) __timer_do(t,2,p)
`,
'esp_intr_alloc.h':`#include <esp_err.h>
#define ESP_INTR_FLAG_LEVEL1 2
#define ESP_INTR_FLAG_LEVEL2 4
#define ESP_INTR_FLAG_LEVEL3 8
#define ESP_INTR_FLAG_LOWMED 14
#define ESP_INTR_FLAG_SHARED 256
#define ESP_INTR_FLAG_EDGE 512
#define ESP_INTR_FLAG_IRAM 1024
typedef struct intr_handle_data_t*intr_handle_t; typedef void(*intr_handler_t)(void*arg);
`,
'driver/ledc.h':`#include <driver/gpio.h>
typedef enum{__LEDC_MODES,LEDC_SPEED_MODE_MAX}ledc_mode_t; typedef enum{LEDC_TIMER_0,LEDC_TIMER_1,LEDC_TIMER_2,LEDC_TIMER_3,LEDC_TIMER_MAX}ledc_timer_t; typedef enum{LEDC_CHANNEL_0,LEDC_CHANNEL_1,LEDC_CHANNEL_2,LEDC_CHANNEL_3,LEDC_CHANNEL_4,LEDC_CHANNEL_5,LEDC_CHANNEL_6,LEDC_CHANNEL_7,LEDC_CHANNEL_MAX}ledc_channel_t;
typedef enum{${Array.from({length:20},(_,i)=>`LEDC_TIMER_${i+1}_BIT=${i+1}`).join(',')},LEDC_TIMER_BIT_MAX}ledc_timer_bit_t; typedef enum{LEDC_AUTO_CLK,LEDC_USE_APB_CLK,LEDC_USE_RC_FAST_CLK,LEDC_USE_REF_TICK,LEDC_USE_XTAL_CLK}ledc_clk_cfg_t; typedef enum{LEDC_INTR_DISABLE,LEDC_INTR_FADE_END}ledc_intr_type_t; typedef enum{LEDC_FADE_NO_WAIT,LEDC_FADE_WAIT_DONE}ledc_fade_mode_t; typedef enum{LEDC_DUTY_DIR_DECREASE,LEDC_DUTY_DIR_INCREASE}ledc_duty_direction_t; typedef enum{LEDC_SLEEP_MODE_NO_ALIVE_NO_PD,LEDC_SLEEP_MODE_NO_ALIVE_ALLOW_PD,LEDC_SLEEP_MODE_KEEP_ALIVE}ledc_sleep_mode_t;
#define LEDC_USE_RTC8M_CLK LEDC_USE_RC_FAST_CLK
typedef struct{ledc_mode_t speed_mode;union{ledc_timer_bit_t duty_resolution;ledc_timer_bit_t bit_num;};ledc_timer_t timer_num;uint32_t freq_hz;ledc_clk_cfg_t clk_cfg;bool deconfigure;}ledc_timer_config_t;
typedef struct{int gpio_num;ledc_mode_t speed_mode;ledc_channel_t channel;ledc_intr_type_t intr_type;ledc_timer_t timer_sel;uint32_t duty;int hpoint;ledc_sleep_mode_t sleep_mode;struct{unsigned int output_invert:1;}flags;}ledc_channel_config_t;
esp_err_t __ledc_timer(int mode,int n,uint32_t hz,int bits,int drop); esp_err_t __ledc_channel(int mode,int n,int pin,int timer,uint32_t duty,int hpoint,int invert); esp_err_t __ledc(int what,int mode,int n,uint32_t v,int more); uint32_t __ledc_get(int what,int mode,int n); esp_err_t __ledc_fade(int mode,int n,uint32_t to,int ms,int now,int waits);
esp_err_t ledc_timer_config(const ledc_timer_config_t*c); esp_err_t ledc_channel_config(const ledc_channel_config_t*c); esp_err_t ledc_set_fade_with_step(ledc_mode_t m,ledc_channel_t n,uint32_t to,uint32_t scale,uint32_t cycles);
#define ledc_set_duty(m,n,d) __ledc(0,m,n,d,-1)
#define ledc_set_duty_with_hpoint(m,n,d,h) __ledc(0,m,n,d,h)
#define ledc_update_duty(m,n) __ledc(1,m,n,0,0)
#define ledc_set_duty_and_update(m,n,d,h) (__ledc(0,m,n,d,h),__ledc(1,m,n,0,0))
#define ledc_stop(m,n,idle) __ledc(2,m,n,idle,0)
#define ledc_set_freq(m,t,f) __ledc(3,m,t,f,0)
#define ledc_timer_pause(m,t) __ledc(4,m,t,0,0)
#define ledc_timer_resume(m,t) __ledc(5,m,t,0,0)
#define ledc_timer_rst(m,t) __ledc(6,m,t,0,0)
#define ledc_set_pin(pin,m,n) __ledc(7,m,n,pin,0)
#define ledc_bind_channel_timer(m,n,t) __ledc(8,m,n,t,0)
#define ledc_get_duty(m,n) __ledc_get(0,m,n)
#define ledc_get_hpoint(m,n) ((int)__ledc_get(1,m,n))
#define ledc_get_freq(m,t) __ledc_get(2,m,t)
#define ledc_fade_func_install(f) __ledc(9,0,0,0,0)
#define ledc_fade_func_uninstall() ((void)__ledc(10,0,0,0,0))
#define ledc_set_fade_with_time(m,n,d,ms) __ledc_fade(m,n,d,ms,0,0)
#define ledc_fade_start(m,n,w) __ledc_fade(m,n,0,-1,1,w)
#define ledc_set_fade_time_and_start(m,n,d,ms,w) __ledc_fade(m,n,d,ms,1,w)
`,
'driver/uart.h':`#include <esp_err.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
typedef int uart_port_t; typedef enum{UART_DATA_5_BITS,UART_DATA_6_BITS,UART_DATA_7_BITS,UART_DATA_8_BITS}uart_word_length_t; typedef enum{UART_STOP_BITS_1=1,UART_STOP_BITS_1_5,UART_STOP_BITS_2}uart_stop_bits_t; typedef enum{UART_PARITY_DISABLE=0,UART_PARITY_EVEN=2,UART_PARITY_ODD=3}uart_parity_t; typedef enum{UART_HW_FLOWCTRL_DISABLE,UART_HW_FLOWCTRL_RTS,UART_HW_FLOWCTRL_CTS,UART_HW_FLOWCTRL_CTS_RTS}uart_hw_flowcontrol_t; typedef enum{UART_SCLK_DEFAULT,UART_SCLK_APB,UART_SCLK_REF_TICK,UART_SCLK_XTAL,UART_SCLK_RTC}uart_sclk_t; typedef enum{UART_DATA,UART_BREAK,UART_BUFFER_FULL,UART_FIFO_OVF,UART_FRAME_ERR,UART_PARITY_ERR,UART_DATA_BREAK,UART_PATTERN_DET,UART_EVENT_MAX}uart_event_type_t;
typedef struct{int baud_rate;uart_word_length_t data_bits;uart_parity_t parity;uart_stop_bits_t stop_bits;uart_hw_flowcontrol_t flow_ctrl;uint8_t rx_flow_ctrl_thresh;uart_sclk_t source_clk;struct{uint32_t allow_pd:1;uint32_t backup_before_sleep:1;}flags;}uart_config_t; typedef struct{uart_event_type_t type;size_t size;bool timeout_flag;}uart_event_t;
#define UART_NUM_0 0
#define UART_NUM_1 1
#define UART_NUM_2 2
#define UART_PIN_NO_CHANGE (-1)
#define UART_FIFO_LEN 128
#define UART_HW_FIFO_LEN(n) 128
esp_err_t uart_param_config(uart_port_t p,const uart_config_t*c); esp_err_t __uart_config(int p,int baud,int bits,int parity,int stops); esp_err_t uart_set_pin(uart_port_t p,int tx,int rx,int rts,int cts); esp_err_t uart_driver_install(uart_port_t p,int rx,int tx,int n,QueueHandle_t*q,int flags); esp_err_t uart_driver_delete(uart_port_t p); bool uart_is_driver_installed(uart_port_t p);
int uart_write_bytes(uart_port_t p,const void*b,size_t n); int uart_read_bytes(uart_port_t p,void*b,uint32_t n,TickType_t t); esp_err_t uart_get_buffered_data_len(uart_port_t p,size_t*n); esp_err_t uart_flush_input(uart_port_t p); esp_err_t uart_wait_tx_done(uart_port_t p,TickType_t t); esp_err_t uart_set_baudrate(uart_port_t p,uint32_t b); esp_err_t uart_get_baudrate(uart_port_t p,uint32_t*b);
#define uart_flush uart_flush_input
#define uart_tx_chars(p,b,n) uart_write_bytes(p,b,n)
#define uart_set_mode(p,m) ESP_OK
#define uart_set_rx_timeout(p,t) ESP_OK
#define uart_enable_rx_intr(p) ESP_OK
`,
'driver/uart_vfs.h':`#include <driver/uart.h>
void __console_waits(int on);
#define uart_vfs_dev_use_driver(p) __console_waits(1)
#define uart_vfs_dev_use_nonblocking(p) __console_waits(0)
#define uart_vfs_dev_port_set_rx_line_endings(p,m) ((void)0)
#define uart_vfs_dev_port_set_tx_line_endings(p,m) ((void)0)
#define esp_vfs_dev_uart_use_driver(p) __console_waits(1)
#define esp_vfs_dev_uart_use_nonblocking(p) __console_waits(0)
#define esp_vfs_dev_uart_port_set_rx_line_endings(p,m) ((void)0)
#define esp_vfs_dev_uart_port_set_tx_line_endings(p,m) ((void)0)
`,
'driver/i2c.h':`#include <driver/gpio.h>
#include <freertos/FreeRTOS.h>
typedef int i2c_port_t; typedef enum{I2C_MODE_SLAVE,I2C_MODE_MASTER,I2C_MODE_MAX}i2c_mode_t; typedef enum{I2C_MASTER_WRITE,I2C_MASTER_READ}i2c_rw_t; typedef enum{I2C_MASTER_ACK,I2C_MASTER_NACK,I2C_MASTER_LAST_NACK}i2c_ack_type_t; typedef void*i2c_cmd_handle_t;
typedef struct{i2c_mode_t mode;int sda_io_num;int scl_io_num;bool sda_pullup_en;bool scl_pullup_en;union{struct{uint32_t clk_speed;}master;struct{uint8_t addr_10bit_en;uint16_t slave_addr;uint32_t maximum_speed;}slave;};uint32_t clk_flags;}i2c_config_t;
#define I2C_NUM_0 0
#define I2C_NUM_1 1
#define I2C_NUM_MAX __I2C_PORTS
esp_err_t i2c_param_config(i2c_port_t p,const i2c_config_t*c); esp_err_t __i2c_config(int p,int sda,int scl,int up,uint32_t hz); esp_err_t __i2c_install(int p,int mode); int __i2c_on(int p); esp_err_t i2c_driver_delete(i2c_port_t p); i2c_cmd_handle_t i2c_cmd_link_create(void); void i2c_cmd_link_delete(i2c_cmd_handle_t c); esp_err_t __i2c_add(i2c_cmd_handle_t c,int what,uint32_t v,size_t n,int ack); esp_err_t __i2c_run(int p,i2c_cmd_handle_t c,TickType_t n);
#define i2c_driver_install(p,mode,rx,tx,f) __i2c_install(p,mode)
#define i2c_master_start(c) __i2c_add(c,0,0,0,0)
#define i2c_master_stop(c) __i2c_add(c,1,0,0,0)
#define i2c_master_write_byte(c,b,ack) __i2c_add(c,2,b,1,ack)
#define i2c_master_write(c,b,n,ack) __i2c_add(c,3,(uint32_t)(b),n,ack)
#define i2c_master_read_byte(c,b,ack) __i2c_add(c,4,(uint32_t)(b),1,ack)
#define i2c_master_read(c,b,n,ack) __i2c_add(c,4,(uint32_t)(b),n,ack)
#define i2c_master_cmd_begin(p,c,n) __i2c_run(p,c,n)
#define i2c_set_timeout(p,t) ESP_OK
#define i2c_filter_enable(p,n) ESP_OK
esp_err_t i2c_master_write_to_device(i2c_port_t p,uint8_t a,const uint8_t*b,size_t n,TickType_t t); esp_err_t i2c_master_read_from_device(i2c_port_t p,uint8_t a,uint8_t*b,size_t n,TickType_t t); esp_err_t i2c_master_write_read_device(i2c_port_t p,uint8_t a,const uint8_t*w,size_t nw,uint8_t*r,size_t nr,TickType_t t);
`,
'driver/i2c_master.h':`#include <driver/i2c.h>
typedef int i2c_port_num_t; typedef enum{I2C_CLK_SRC_DEFAULT,I2C_CLK_SRC_XTAL,I2C_CLK_SRC_RC_FAST,I2C_CLK_SRC_APB}i2c_clock_source_t; typedef enum{I2C_ADDR_BIT_LEN_7,I2C_ADDR_BIT_LEN_10}i2c_addr_bit_len_t; typedef struct __i2c_bus{int port;}*i2c_master_bus_handle_t; typedef struct __i2c_dev{int port;uint16_t address;uint32_t hz;}*i2c_master_dev_handle_t;
typedef struct{i2c_port_num_t i2c_port;int sda_io_num;int scl_io_num;i2c_clock_source_t clk_source;uint8_t glitch_ignore_cnt;int intr_priority;size_t trans_queue_depth;struct{uint32_t enable_internal_pullup:1;uint32_t allow_pd:1;}flags;}i2c_master_bus_config_t; typedef struct{i2c_addr_bit_len_t dev_addr_length;uint16_t device_address;uint32_t scl_speed_hz;uint32_t scl_wait_us;struct{uint32_t disable_ack_check:1;}flags;}i2c_device_config_t;
#define I2C_ADDR_BIT_LEN_7BIT I2C_ADDR_BIT_LEN_7
#define I2C_NUM_AUTO (-1)
esp_err_t i2c_new_master_bus(const i2c_master_bus_config_t*c,i2c_master_bus_handle_t*out); esp_err_t i2c_del_master_bus(i2c_master_bus_handle_t b); esp_err_t i2c_master_bus_add_device(i2c_master_bus_handle_t b,const i2c_device_config_t*c,i2c_master_dev_handle_t*out); esp_err_t i2c_master_bus_rm_device(i2c_master_dev_handle_t d); esp_err_t __i2c_move(int port,int address,uint32_t hz,const uint8_t*w,size_t nw,uint8_t*r,size_t nr,int ms);
#define i2c_master_transmit(d,b,n,ms) __i2c_move((d)->port,(d)->address,(d)->hz,b,n,0,0,ms)
#define i2c_master_receive(d,b,n,ms) __i2c_move((d)->port,(d)->address,(d)->hz,0,0,b,n,ms)
#define i2c_master_transmit_receive(d,w,nw,r,nr,ms) __i2c_move((d)->port,(d)->address,(d)->hz,w,nw,r,nr,ms)
#define i2c_master_probe(b,a,ms) __i2c_move((b)->port,a,0,0,0,0,0,ms)
#define i2c_master_bus_reset(b) ESP_OK
#define i2c_master_bus_wait_all_done(b,ms) ESP_OK
`,
'driver/spi_master.h':`#include <driver/gpio.h>
#include <freertos/FreeRTOS.h>
#include <string.h>
#include <stdlib.h>
typedef enum{SPI1_HOST,SPI2_HOST,SPI3_HOST,SPI_HOST_MAX}spi_host_device_t; typedef int spi_dma_chan_t; typedef enum{SPI_CLK_SRC_DEFAULT,SPI_CLK_SRC_APB,SPI_CLK_SRC_XTAL}spi_clock_source_t;
#define HSPI_HOST SPI2_HOST
#define VSPI_HOST SPI3_HOST
#define FSPI_HOST SPI2_HOST
#define SPI_DMA_DISABLED 0
#define SPI_DMA_CH1 1
#define SPI_DMA_CH2 2
#define SPI_DMA_CH_AUTO 3
#define SPI_MASTER_FREQ_8M 8000000
#define SPI_MASTER_FREQ_10M 10000000
#define SPI_MASTER_FREQ_20M 20000000
#define SPI_MASTER_FREQ_26M 26666667
#define SPI_MASTER_FREQ_40M 40000000
#define SPI_MASTER_FREQ_80M 80000000
#define SPICOMMON_BUSFLAG_MASTER 1
#define SPI_DEVICE_TXBIT_LSBFIRST 1
#define SPI_DEVICE_RXBIT_LSBFIRST 2
#define SPI_DEVICE_BIT_LSBFIRST 3
#define SPI_DEVICE_3WIRE 4
#define SPI_DEVICE_POSITIVE_CS 8
#define SPI_DEVICE_HALFDUPLEX 16
#define SPI_DEVICE_NO_DUMMY 64
#define SPI_TRANS_USE_RXDATA 4
#define SPI_TRANS_USE_TXDATA 8
#define SPI_TRANS_CS_KEEP_ACTIVE 256
typedef struct{union{int mosi_io_num;int data0_io_num;};union{int miso_io_num;int data1_io_num;};int sclk_io_num;union{int quadwp_io_num;int data2_io_num;};union{int quadhd_io_num;int data3_io_num;};int data4_io_num,data5_io_num,data6_io_num,data7_io_num;int max_transfer_sz;uint32_t flags;int isr_cpu_id;int intr_flags;}spi_bus_config_t;
typedef struct spi_transaction_t{uint32_t flags;uint16_t cmd;uint64_t addr;size_t length;size_t rxlength;void*user;union{const void*tx_buffer;uint8_t tx_data[4];};union{void*rx_buffer;uint8_t rx_data[4];};}spi_transaction_t; typedef void(*transaction_cb_t)(spi_transaction_t*t);
typedef struct{uint8_t command_bits;uint8_t address_bits;uint8_t dummy_bits;uint8_t mode;spi_clock_source_t clock_source;uint16_t duty_cycle_pos;uint16_t cs_ena_pretrans;uint8_t cs_ena_posttrans;int clock_speed_hz;int input_delay_ns;int spics_io_num;uint32_t flags;int queue_size;transaction_cb_t pre_cb;transaction_cb_t post_cb;}spi_device_interface_config_t;
typedef struct spi_device_t{int host;spi_device_interface_config_t c;spi_transaction_t*done[16];int from,to;}*spi_device_handle_t;
esp_err_t spi_bus_initialize(spi_host_device_t h,const spi_bus_config_t*c,spi_dma_chan_t d); esp_err_t __spi_bus(int h,int mosi,int miso,int sclk,int most); esp_err_t spi_bus_free(spi_host_device_t h); esp_err_t spi_bus_add_device(spi_host_device_t h,const spi_device_interface_config_t*c,spi_device_handle_t*out); esp_err_t __spi_device(int h,int cs,int high,int hz,int mode); esp_err_t spi_bus_remove_device(spi_device_handle_t d); esp_err_t __spi_run(int h,int cs,int mode,int hz,uint32_t flags,int keep,int nc,uint32_t cmd,int na,uint64_t addr,int dummy,const void*tx,int ntx,void*rx,int nrx);
esp_err_t spi_device_transmit(spi_device_handle_t d,spi_transaction_t*t); esp_err_t spi_device_queue_trans(spi_device_handle_t d,spi_transaction_t*t,TickType_t n); esp_err_t spi_device_get_trans_result(spi_device_handle_t d,spi_transaction_t**t,TickType_t n); esp_err_t spi_device_get_actual_freq(spi_device_handle_t d,int*khz);
#define spi_device_polling_transmit spi_device_transmit
#define spi_device_polling_start(d,t,n) spi_device_transmit(d,t)
#define spi_device_polling_end(d,n) ESP_OK
#define spi_device_acquire_bus(d,n) ESP_OK
#define spi_device_release_bus(d) ((void)0)
`,
'driver/gptimer.h':`#include <esp_err.h>
#include <esp_attr.h>
typedef struct gptimer_t*gptimer_handle_t; typedef enum{GPTIMER_CLK_SRC_DEFAULT,GPTIMER_CLK_SRC_APB,GPTIMER_CLK_SRC_XTAL}gptimer_clock_source_t; typedef enum{GPTIMER_COUNT_DOWN,GPTIMER_COUNT_UP}gptimer_count_direction_t;
typedef struct{gptimer_clock_source_t clk_src;gptimer_count_direction_t direction;uint32_t resolution_hz;int intr_priority;struct{uint32_t intr_shared:1;uint32_t allow_pd:1;uint32_t backup_before_sleep:1;}flags;}gptimer_config_t; typedef struct{uint64_t alarm_count;uint64_t reload_count;struct{uint32_t auto_reload_on_alarm:1;}flags;}gptimer_alarm_config_t; typedef struct{uint64_t count_value;uint64_t alarm_value;}gptimer_alarm_event_data_t; typedef bool(*gptimer_alarm_cb_t)(gptimer_handle_t t,const gptimer_alarm_event_data_t*e,void*arg); typedef struct{gptimer_alarm_cb_t on_alarm;}gptimer_event_callbacks_t;
gptimer_handle_t __gptimer(uint32_t hz,int up); esp_err_t __gptimer_do(gptimer_handle_t t,int what,uint64_t a,uint64_t b,int c); esp_err_t gptimer_new_timer(const gptimer_config_t*c,gptimer_handle_t*out); esp_err_t gptimer_register_event_callbacks(gptimer_handle_t t,const gptimer_event_callbacks_t*c,void*arg); esp_err_t gptimer_set_alarm_action(gptimer_handle_t t,const gptimer_alarm_config_t*c); esp_err_t gptimer_get_raw_count(gptimer_handle_t t,uint64_t*v);
#define gptimer_enable(t) __gptimer_do(t,0,0,0,0)
#define gptimer_disable(t) __gptimer_do(t,1,0,0,0)
#define gptimer_start(t) __gptimer_do(t,2,0,0,0)
#define gptimer_stop(t) __gptimer_do(t,3,0,0,0)
#define gptimer_set_raw_count(t,v) __gptimer_do(t,4,v,0,0)
#define gptimer_del_timer(t) __gptimer_do(t,5,0,0,0)
`,
'driver/pulse_cnt.h':`#include <driver/gpio.h>
typedef struct pcnt_unit_t*pcnt_unit_handle_t; typedef struct pcnt_chan_t*pcnt_channel_handle_t; typedef enum{PCNT_CHANNEL_EDGE_ACTION_HOLD,PCNT_CHANNEL_EDGE_ACTION_INCREASE,PCNT_CHANNEL_EDGE_ACTION_DECREASE}pcnt_channel_edge_action_t; typedef enum{PCNT_CHANNEL_LEVEL_ACTION_KEEP,PCNT_CHANNEL_LEVEL_ACTION_INVERSE,PCNT_CHANNEL_LEVEL_ACTION_HOLD}pcnt_channel_level_action_t; typedef enum{PCNT_UNIT_ZERO_CROSS_POS_ZERO,PCNT_UNIT_ZERO_CROSS_NEG_ZERO,PCNT_UNIT_ZERO_CROSS_NEG_POS,PCNT_UNIT_ZERO_CROSS_POS_NEG}pcnt_unit_zero_cross_mode_t;
typedef struct{int low_limit;int high_limit;int intr_priority;struct{uint32_t accum_count:1;}flags;}pcnt_unit_config_t; typedef struct{int edge_gpio_num;int level_gpio_num;struct{uint32_t invert_edge_input:1;uint32_t invert_level_input:1;uint32_t virt_edge_io_level:1;uint32_t virt_level_io_level:1;uint32_t io_loop_back:1;}flags;}pcnt_chan_config_t; typedef struct{uint32_t max_glitch_ns;}pcnt_glitch_filter_config_t; typedef struct{int watch_point_value;pcnt_unit_zero_cross_mode_t zero_cross_mode;}pcnt_watch_event_data_t; typedef bool(*pcnt_watch_cb_t)(pcnt_unit_handle_t u,const pcnt_watch_event_data_t*e,void*arg); typedef struct{pcnt_watch_cb_t on_reach;}pcnt_event_callbacks_t;
pcnt_unit_handle_t __pcnt(int low,int high,int keep); pcnt_channel_handle_t __pcnt_channel(pcnt_unit_handle_t u,int edge,int level,int flip); esp_err_t __pcnt_do(void*h,int what,int a,int b); esp_err_t pcnt_new_unit(const pcnt_unit_config_t*c,pcnt_unit_handle_t*out); esp_err_t pcnt_new_channel(pcnt_unit_handle_t u,const pcnt_chan_config_t*c,pcnt_channel_handle_t*out); esp_err_t pcnt_unit_get_count(pcnt_unit_handle_t u,int*v); esp_err_t pcnt_unit_register_event_callbacks(pcnt_unit_handle_t u,const pcnt_event_callbacks_t*c,void*arg);
#define pcnt_channel_set_edge_action(c,up,down) __pcnt_do(c,0,up,down)
#define pcnt_channel_set_level_action(c,high,low) __pcnt_do(c,1,high,low)
#define pcnt_unit_add_watch_point(u,v) __pcnt_do(u,2,v,0)
#define pcnt_unit_remove_watch_point(u,v) __pcnt_do(u,3,v,0)
#define pcnt_unit_enable(u) __pcnt_do(u,4,0,0)
#define pcnt_unit_disable(u) __pcnt_do(u,4,0,0)
#define pcnt_unit_start(u) __pcnt_do(u,5,1,0)
#define pcnt_unit_stop(u) __pcnt_do(u,5,0,0)
#define pcnt_unit_clear_count(u) __pcnt_do(u,6,0,0)
#define pcnt_unit_set_glitch_filter(u,c) ESP_OK
#define pcnt_del_unit(u) __pcnt_do(u,5,0,0)
#define pcnt_del_channel(c) ESP_OK
`,
'driver/rmt_encoder.h':`#include <driver/gpio.h>
#include <stdlib.h>
#include <string.h>
typedef union{struct{uint16_t duration0:15;uint16_t level0:1;uint16_t duration1:15;uint16_t level1:1;};uint32_t val;}rmt_symbol_word_t; typedef enum{RMT_ENCODING_RESET=0,RMT_ENCODING_COMPLETE=1,RMT_ENCODING_MEM_FULL=2,RMT_ENCODING_WITH_EOF=4}rmt_encode_state_t; typedef struct rmt_channel_t*rmt_channel_handle_t; typedef struct rmt_encoder_t rmt_encoder_t; typedef rmt_encoder_t*rmt_encoder_handle_t;
struct rmt_encoder_t{size_t(*encode)(rmt_encoder_t*e,rmt_channel_handle_t c,const void*p,size_t n,rmt_encode_state_t*st);esp_err_t(*reset)(rmt_encoder_t*e);esp_err_t(*del)(rmt_encoder_t*e);};
typedef struct{rmt_symbol_word_t bit0;rmt_symbol_word_t bit1;struct{uint32_t msb_first:1;}flags;}rmt_bytes_encoder_config_t; typedef struct{int __x;}rmt_copy_encoder_config_t;
void __rmt_push(rmt_channel_handle_t c,uint32_t symbol); esp_err_t rmt_new_bytes_encoder(const rmt_bytes_encoder_config_t*c,rmt_encoder_handle_t*out); esp_err_t rmt_new_copy_encoder(const rmt_copy_encoder_config_t*c,rmt_encoder_handle_t*out);
#define rmt_del_encoder(e) (e)->del(e)
#define rmt_encoder_reset(e) (e)->reset(e)
#define rmt_alloc_encoder_mem(n) calloc(1,n)
`,
'driver/rmt_tx.h':`#include <driver/rmt_encoder.h>
#include <freertos/FreeRTOS.h>
typedef enum{RMT_CLK_SRC_DEFAULT,RMT_CLK_SRC_APB,RMT_CLK_SRC_XTAL}rmt_clock_source_t; typedef struct{int gpio_num;rmt_clock_source_t clk_src;uint32_t resolution_hz;size_t mem_block_symbols;size_t trans_queue_depth;int intr_priority;struct{uint32_t invert_out:1;uint32_t with_dma:1;uint32_t io_loop_back:1;uint32_t io_od_mode:1;uint32_t allow_pd:1;}flags;}rmt_tx_channel_config_t; typedef struct{int loop_count;struct{uint32_t eot_level:1;uint32_t queue_nonblocking:1;}flags;}rmt_transmit_config_t; typedef struct{size_t num_symbols;}rmt_tx_done_event_data_t; typedef bool(*rmt_tx_done_callback_t)(rmt_channel_handle_t c,const rmt_tx_done_event_data_t*e,void*arg); typedef struct{rmt_tx_done_callback_t on_trans_done;}rmt_tx_event_callbacks_t; typedef struct{uint32_t frequency_hz;float duty_cycle;}rmt_carrier_config_t;
rmt_channel_handle_t __rmt(int pin,uint32_t hz,int invert); esp_err_t __rmt_do(rmt_channel_handle_t c,int what,int a,int b); esp_err_t rmt_new_tx_channel(const rmt_tx_channel_config_t*c,rmt_channel_handle_t*out); esp_err_t rmt_transmit(rmt_channel_handle_t c,rmt_encoder_handle_t e,const void*p,size_t n,const rmt_transmit_config_t*t);
#define rmt_enable(c) __rmt_do(c,0,1,0)
#define rmt_disable(c) __rmt_do(c,0,0,0)
#define rmt_tx_wait_all_done(c,ms) __rmt_do(c,2,ms,0)
#define rmt_del_channel(c) __rmt_do(c,3,0,0)
#define rmt_tx_register_event_callbacks(c,q,a) ESP_OK
`,
'led_strip.h':`#include <driver/rmt_tx.h>
typedef struct led_strip_t*led_strip_handle_t; typedef enum{LED_STRIP_COLOR_COMPONENT_FMT_GRB,LED_STRIP_COLOR_COMPONENT_FMT_RGB,LED_STRIP_COLOR_COMPONENT_FMT_GRBW}led_color_component_format_t; typedef enum{LED_MODEL_WS2812,LED_MODEL_SK6812,LED_MODEL_WS2811}led_model_t; typedef enum{LED_PIXEL_FORMAT_GRB,LED_PIXEL_FORMAT_GRBW}led_pixel_format_t;
typedef struct{int strip_gpio_num;uint32_t max_leds;led_pixel_format_t led_pixel_format;led_model_t led_model;led_color_component_format_t color_component_format;struct{uint32_t invert_out:1;}flags;}led_strip_config_t; typedef struct{rmt_clock_source_t clk_src;uint32_t resolution_hz;size_t mem_block_symbols;struct{uint32_t with_dma:1;}flags;}led_strip_rmt_config_t; struct led_strip_t{rmt_channel_handle_t c;rmt_encoder_handle_t e;uint32_t n;int bytes;int rgb;uint8_t*p;};
esp_err_t led_strip_new_rmt_device(const led_strip_config_t*c,const led_strip_rmt_config_t*r,led_strip_handle_t*out); esp_err_t led_strip_set_pixel(led_strip_handle_t s,uint32_t i,uint32_t r,uint32_t g,uint32_t b); esp_err_t led_strip_set_pixel_hsv(led_strip_handle_t s,uint32_t i,uint16_t h,uint8_t sat,uint8_t v); esp_err_t led_strip_refresh(led_strip_handle_t s); esp_err_t led_strip_clear(led_strip_handle_t s); esp_err_t led_strip_del(led_strip_handle_t s);
`,
'nvs.h':`#include <esp_err.h>
typedef uint32_t nvs_handle_t; typedef nvs_handle_t nvs_handle; typedef enum{NVS_READONLY,NVS_READWRITE}nvs_open_mode_t;
#define ESP_ERR_NVS_BASE 0x1100
#define ESP_ERR_NVS_NOT_INITIALIZED 0x1101
#define ESP_ERR_NVS_NOT_FOUND 0x1102
#define ESP_ERR_NVS_TYPE_MISMATCH 0x1103
#define ESP_ERR_NVS_READ_ONLY 0x1104
#define ESP_ERR_NVS_NOT_ENOUGH_SPACE 0x1105
#define ESP_ERR_NVS_INVALID_NAME 0x1106
#define ESP_ERR_NVS_INVALID_HANDLE 0x1107
#define ESP_ERR_NVS_KEY_TOO_LONG 0x1109
#define ESP_ERR_NVS_INVALID_LENGTH 0x110C
#define ESP_ERR_NVS_NO_FREE_PAGES 0x110D
#define ESP_ERR_NVS_NEW_VERSION_FOUND 0x1110
esp_err_t nvs_open(const char*ns,nvs_open_mode_t m,nvs_handle_t*out); void nvs_close(nvs_handle_t h); esp_err_t nvs_commit(nvs_handle_t h); esp_err_t nvs_erase_key(nvs_handle_t h,const char*k); esp_err_t nvs_erase_all(nvs_handle_t h);
typedef enum{NVS_TYPE_U8=0x01,NVS_TYPE_I8=0x11,NVS_TYPE_U16=0x02,NVS_TYPE_I16=0x12,NVS_TYPE_U32=0x04,NVS_TYPE_I32=0x14,NVS_TYPE_U64=0x08,NVS_TYPE_I64=0x18,NVS_TYPE_STR=0x21,NVS_TYPE_BLOB=0x42,NVS_TYPE_ANY=0xff}nvs_type_t; esp_err_t nvs_find_key(nvs_handle_t h,const char*k,nvs_type_t*type);
esp_err_t __nvs_set(nvs_handle_t h,const char*k,int kind,int64_t v); esp_err_t __nvs_get(nvs_handle_t h,const char*k,int kind,void*p); esp_err_t __nvs_put(nvs_handle_t h,const char*k,int kind,const void*p,size_t n); esp_err_t __nvs_take(nvs_handle_t h,const char*k,int kind,void*p,size_t*n);
${['u8','i8','u16','i16','u32','i32','u64','i64'].map((t,i)=>`#define nvs_set_${t}(h,k,v) __nvs_set(h,k,${i},v)\n#define nvs_get_${t}(h,k,p) __nvs_get(h,k,${i},p)`).join('\n')}
#define nvs_set_str(h,k,p) __nvs_put(h,k,10,p,0)
#define nvs_get_str(h,k,p,n) __nvs_take(h,k,10,p,n)
#define nvs_set_blob(h,k,p,n) __nvs_put(h,k,11,p,n)
#define nvs_get_blob(h,k,p,n) __nvs_take(h,k,11,p,n)
`,
'nvs_flash.h':`#include <nvs.h>
esp_err_t nvs_flash_init(void); esp_err_t nvs_flash_erase(void);
#define nvs_flash_deinit() ESP_OK
`,
'stdio.h':`#include <stdint.h>
#include <stddef.h>
#include <stdarg.h>
typedef struct __file FILE; extern int __streams[3];
#define stdin ((FILE*)&__streams[0])
#define stdout ((FILE*)&__streams[1])
#define stderr ((FILE*)&__streams[2])
#define EOF (-1)
#define _IONBF 2
#define _IOLBF 1
#define _IOFBF 0
#define BUFSIZ 128
int printf(const char*f,...); int vprintf(const char*f,va_list a); int fprintf(FILE*s,const char*f,...); int vfprintf(FILE*s,const char*f,va_list a); int puts(const char*t); int fputs(const char*t,FILE*s); int fputc(int c,FILE*s); int fflush(FILE*s); int fgetc(FILE*s); char*fgets(char*b,int n,FILE*s); int setvbuf(FILE*s,char*b,int m,size_t n); size_t fwrite(const void*p,size_t n,size_t k,FILE*s);
int sprintf(char*b,const char*f,...); int snprintf(char*b,size_t n,const char*f,...); int vsprintf(char*b,const char*f,va_list a); int vsnprintf(char*b,size_t n,const char*f,va_list a); int sscanf(const char*b,const char*f,...);
#define putc(c,s) fputc(c,s)
#define putchar(c) fputc(c,stdout)
#define getc(s) fgetc(s)
#define getchar() fgetc(stdin)
#define perror(t) fprintf(stderr,"%s\\n",t)
`,
'unistd.h':`#include <stdint.h>
int usleep(uint32_t us); unsigned int sleep(unsigned int s);
`,
'sys/time.h':`#include <stdint.h>
typedef int64_t time_t; typedef long suseconds_t; struct timeval{time_t tv_sec;suseconds_t tv_usec;}; struct timezone{int tz_minuteswest;int tz_dsttime;}; int gettimeofday(struct timeval*t,void*z); time_t time(time_t*t);
`,
'sys/param.h':`#define MIN(a,b) (((a)<(b))?(a):(b))
#define MAX(a,b) (((a)>(b))?(a):(b))
`,
'soc/soc.h':`#include <esp_bit_defs.h>
#include <stdint.h>
#define REG_WRITE(r,v) (*(volatile uint32_t*)(r)=(v))
#define REG_READ(r) (*(volatile uint32_t*)(r))
#define REG_SET_BIT(r,b) (*(volatile uint32_t*)(r)|=(b))
#define REG_CLR_BIT(r,b) (*(volatile uint32_t*)(r)&=~(b))
#define REG_GET_BIT(r,b) (*(volatile uint32_t*)(r)&(b))
#define WRITE_PERI_REG(r,v) REG_WRITE(r,v)
#define READ_PERI_REG(r) REG_READ(r)
#define SET_PERI_REG_MASK(r,m) REG_SET_BIT(r,m)
#define CLEAR_PERI_REG_MASK(r,m) REG_CLR_BIT(r,m)
#define DR_REG_GPIO_BASE __GPIO_BASE
`,
};
base['time.h']=base['sys/time.h'];
const registers=[['OUT',4],['OUT_W1TS',8],['OUT_W1TC',0xc],['OUT1',0x10],['OUT1_W1TS',0x14],['OUT1_W1TC',0x18],['ENABLE',0x20],['ENABLE_W1TS',0x24],['ENABLE_W1TC',0x28],['ENABLE1',0x2c],['ENABLE1_W1TS',0x30],['ENABLE1_W1TC',0x34],['STRAP',0x38],['IN',0x3c],['IN1',0x40],['STATUS',0x44],['STATUS_W1TS',0x48],['STATUS_W1TC',0x4c],['STATUS1',0x50],['STATUS1_W1TS',0x54],['STATUS1_W1TC',0x58]];
/** Where each chip keeps the way in which a pin interrupts. */
export const pinRegister=id=>id==='esp32'?0x88:0x74;
function gpioStruct(chip){
 const wide=chip.count>32,small=chip.id==='esp32c3',high=n=>`union{struct{uint32_t ${n}:${Math.max(1,chip.count-32)};};uint32_t val;}`,word=(n,inner)=>small?`union{struct{uint32_t ${inner}:26;};uint32_t val;}${n};`:`uint32_t ${n};`,top=(n)=>small||!wide?`uint32_t ${n};`:`${high('data')}${n};`;
 return `typedef volatile struct{uint32_t bt_select;${word('out','data')}${word('out_w1ts','out_w1ts')}${word('out_w1tc','out_w1tc')}${top('out1')}${top('out1_w1ts')}${top('out1_w1tc')}uint32_t sdio_select;${word('enable','data')}${word('enable_w1ts','enable_w1ts')}${word('enable_w1tc','enable_w1tc')}${top('enable1')}${top('enable1_w1ts')}${top('enable1_w1tc')}uint32_t strap;${word('in','data')}${top('in1')}${word('status','status')}${word('status_w1ts','status_w1ts')}${word('status_w1tc','status_w1tc')}uint32_t status1;uint32_t status1_w1ts;uint32_t status1_w1tc;uint32_t __gap[${(pinRegister(chip.id)-0x5c)/4}];union{struct{uint32_t sync2_bypass:2;uint32_t pad_driver:1;uint32_t sync1_bypass:2;uint32_t reserved:2;uint32_t int_type:3;uint32_t wakeup_enable:1;uint32_t config:2;uint32_t int_ena:5;};uint32_t val;}pin[${chip.count}];}gpio_dev_t;\n#define GPIO (*(gpio_dev_t*)__GPIO_BASE)\n`;
}
/** The headers for a chip, with what changes from one to another. */
export function headersOf(chip,led){
 const own={...base},{id,count}=chip,upper=id.toUpperCase(),c3=id==='esp32c3',s3=id==='esp32s3',ports=chip.uarts.length;
 own['sdkconfig.h']=`#define CONFIG_IDF_TARGET "${id}"
#define ${chip.define} 1
#define CONFIG_IDF_TARGET_ARCH_${c3?'RISCV':'XTENSA'} 1
#define CONFIG_FREERTOS_HZ 100
#define CONFIG_FREERTOS_UNICORE 1
#define CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ 160
#define CONFIG_BLINK_GPIO ${led}
#define CONFIG_BLINK_LED_GPIO 1
#define CONFIG_BLINK_PERIOD 1000
#define portNUM_PROCESSORS 1
#define configNUM_CORES 1
#define __GPIO_BASE 0x${chip.gpio.toString(16)}
#define __I2C_PORTS ${c3?1:2}
#define __LEDC_MODES ${chip.fast?'LEDC_HIGH_SPEED_MODE,':''}LEDC_LOW_SPEED_MODE
#define SOC_GPIO_PIN_COUNT ${count}
#define SOC_UART_NUM ${ports}
#define SOC_LEDC_CHANNEL_NUM ${chip.fast?8:chip.ledc}
#define SOC_ADC_DIGI_MAX_BITWIDTH 12
`;
 own['esp_chip_info.h']=`#include <stdint.h>
typedef enum{CHIP_ESP32=1,CHIP_ESP32S2=2,CHIP_ESP32C3=5,CHIP_ESP32S3=9}esp_chip_model_t; typedef struct{esp_chip_model_t model;uint32_t features;uint16_t revision;uint8_t cores;}esp_chip_info_t; void esp_chip_info(esp_chip_info_t*c);
#define CHIP_FEATURE_EMB_FLASH 1
#define CHIP_FEATURE_WIFI_BGN 2
#define CHIP_FEATURE_BLE 16
#define CHIP_FEATURE_BT 32
#define __CHIP CHIP_${upper}
#define __CORES ${chip.cores}
`;
 const valid=[...Array(count).keys()].filter(n=>chip.pins.includes(n)),mask=list=>'0x'+list.reduce((m,n)=>m|1n<<BigInt(n),0n).toString(16)+'ULL';
 own['driver/gpio.h']=`#include <sdkconfig.h>
#include <esp_err.h>
#include <esp_attr.h>
#include <esp_bit_defs.h>
#include <esp_intr_alloc.h>
typedef enum{GPIO_NUM_NC=-1,${valid.map(n=>`GPIO_NUM_${n}=${n}`).join(',')},GPIO_NUM_MAX=${count}}gpio_num_t; typedef enum{GPIO_INTR_DISABLE,GPIO_INTR_POSEDGE,GPIO_INTR_NEGEDGE,GPIO_INTR_ANYEDGE,GPIO_INTR_LOW_LEVEL,GPIO_INTR_HIGH_LEVEL,GPIO_INTR_MAX}gpio_int_type_t; typedef enum{GPIO_MODE_DISABLE=0,GPIO_MODE_INPUT=1,GPIO_MODE_OUTPUT=2,GPIO_MODE_INPUT_OUTPUT=3,GPIO_MODE_OUTPUT_OD=6,GPIO_MODE_INPUT_OUTPUT_OD=7}gpio_mode_t; typedef enum{GPIO_PULLUP_DISABLE,GPIO_PULLUP_ENABLE}gpio_pullup_t; typedef enum{GPIO_PULLDOWN_DISABLE,GPIO_PULLDOWN_ENABLE}gpio_pulldown_t; typedef enum{GPIO_PULLUP_ONLY,GPIO_PULLDOWN_ONLY,GPIO_PULLUP_PULLDOWN,GPIO_FLOATING}gpio_pull_mode_t; typedef enum{GPIO_DRIVE_CAP_0,GPIO_DRIVE_CAP_1,GPIO_DRIVE_CAP_2,GPIO_DRIVE_CAP_DEFAULT=2,GPIO_DRIVE_CAP_3,GPIO_DRIVE_CAP_MAX}gpio_drive_cap_t;
typedef struct{uint64_t pin_bit_mask;gpio_mode_t mode;gpio_pullup_t pull_up_en;gpio_pulldown_t pull_down_en;gpio_int_type_t intr_type;}gpio_config_t; typedef void(*gpio_isr_t)(void*arg); typedef intr_handle_t gpio_isr_handle_t;
#define GPIO_IS_VALID_GPIO(n) ((n)>=0&&(n)<${count}&&(${mask(valid)}>>(n)&1))
#define GPIO_IS_VALID_OUTPUT_GPIO(n) (GPIO_IS_VALID_GPIO(n)&&!(${mask(chip.inputOnly)}>>(n)&1))
${valid.map(n=>`#define GPIO_SEL_${n} (1ULL<<${n})`).join('\n')}
esp_err_t gpio_config(const gpio_config_t*c); esp_err_t gpio_reset_pin(gpio_num_t n); esp_err_t gpio_set_direction(gpio_num_t n,gpio_mode_t m); esp_err_t gpio_set_level(gpio_num_t n,uint32_t v); int gpio_get_level(gpio_num_t n); esp_err_t gpio_set_pull_mode(gpio_num_t n,gpio_pull_mode_t m); esp_err_t gpio_set_intr_type(gpio_num_t n,gpio_int_type_t t); esp_err_t gpio_install_isr_service(int flags); esp_err_t gpio_isr_handler_add(gpio_num_t n,gpio_isr_t f,void*arg); esp_err_t gpio_isr_handler_remove(gpio_num_t n); esp_err_t gpio_isr_register(void(*f)(void*),void*arg,int flags,gpio_isr_handle_t*h);
esp_err_t __gpio(int what,int n,int v); esp_err_t __gpio_mask(uint64_t mask,int mode);
#define gpio_pullup_en(n) __gpio(0,n,1)
#define gpio_pullup_dis(n) __gpio(0,n,0)
#define gpio_pulldown_en(n) __gpio(1,n,1)
#define gpio_pulldown_dis(n) __gpio(1,n,0)
#define gpio_intr_enable(n) __gpio(2,n,1)
#define gpio_intr_disable(n) __gpio(2,n,0)
#define gpio_wakeup_enable(n,t) __gpio(3,n,t)
#define gpio_wakeup_disable(n) __gpio(3,n,0)
#define gpio_input_enable(n) __gpio(4,n,1)
#define gpio_hold_en(n) __gpio(5,n,1)
#define gpio_hold_dis(n) __gpio(5,n,0)
#define gpio_deep_sleep_hold_en() ((void)0)
#define gpio_deep_sleep_hold_dis() ((void)0)
#define gpio_uninstall_isr_service() ((void)0)
#define gpio_set_drive_capability(n,c) ESP_OK
#define gpio_pad_select_gpio(n) ((void)0)
#define esp_rom_gpio_pad_select_gpio(n) ((void)0)
#define rtc_gpio_pullup_en(n) __gpio(0,n,1)
#define rtc_gpio_pullup_dis(n) __gpio(0,n,0)
#define rtc_gpio_pulldown_en(n) __gpio(1,n,1)
#define rtc_gpio_pulldown_dis(n) __gpio(1,n,0)
#define rtc_gpio_isolate(n) ESP_OK
#define rtc_gpio_hold_en(n) __gpio(5,n,1)
#define rtc_gpio_hold_dis(n) __gpio(5,n,0)
#define rtc_gpio_init(n) ESP_OK
#define rtc_gpio_deinit(n) ESP_OK
`;
 for(const n of ['driver/rtc_io.h','rom/gpio.h','esp_rom_gpio.h','hal/gpio_types.h','soc/gpio_num.h'])own[n]=own['driver/gpio.h'];
 own['soc/gpio_struct.h']='#include <driver/gpio.h>\n'+gpioStruct(chip);own['soc/gpio_reg.h']='#include <sdkconfig.h>\n#include <soc/soc.h>\n'+registers.map(([n,at])=>`#define GPIO_${n}_REG (__GPIO_BASE + 0x${at.toString(16)})`).join('\n')+'\n';own['hal/gpio_ll.h']=own['soc/gpio_struct.h']+`#define GPIO_LL_GET_HW(n) (&GPIO)\n#define gpio_ll_set_level(h,n,v) ((void)gpio_set_level(n,v))\n#define gpio_ll_get_level(h,n) gpio_get_level(n)\n`;
 // The converter: which channel is on which pin.
 const channels=n=>(chip.adc[n]||[]).map((pin,i)=>`#define ADC${n+1}_CHANNEL_${i}_GPIO_NUM ${pin}\n#define ADC${n+1}_GPIO${pin}_CHANNEL ${i}`).join('\n');
 own['hal/adc_types.h']=`#include <sdkconfig.h>
#include <esp_err.h>
typedef enum{ADC_UNIT_1,ADC_UNIT_2}adc_unit_t; typedef enum{${numbered('ADC_CHANNEL_',10)}}adc_channel_t; typedef enum{ADC_ATTEN_DB_0,ADC_ATTEN_DB_2_5,ADC_ATTEN_DB_6,ADC_ATTEN_DB_12,ADC_ATTEN_DB_11=3}adc_atten_t; typedef enum{ADC_BITWIDTH_DEFAULT=0,ADC_BITWIDTH_9=9,ADC_BITWIDTH_10=10,ADC_BITWIDTH_11=11,ADC_BITWIDTH_12=12,ADC_BITWIDTH_13=13}adc_bitwidth_t; typedef enum{ADC_ULP_MODE_DISABLE}adc_ulp_mode_t; typedef int adc_oneshot_clk_src_t;
#define ADC_ATTENDB_MAX 4
${channels(0)}
${channels(1)}
int __adc_read(int unit,int channel,int atten,int bits,int*to); int __adc_mv(int raw,int atten,int bits);
`;
 own['soc/adc_channel.h']=own['hal/adc_types.h'];
 own['driver/adc.h']=`#include <hal/adc_types.h>
#define ADC_ATTEN_0db ADC_ATTEN_DB_0
#define ADC_ATTEN_2_5db ADC_ATTEN_DB_2_5
#define ADC_ATTEN_6db ADC_ATTEN_DB_6
#define ADC_ATTEN_11db ADC_ATTEN_DB_11
typedef enum{ADC_WIDTH_BIT_9=0,ADC_WIDTH_BIT_10=1,ADC_WIDTH_BIT_11=2,ADC_WIDTH_BIT_12=3,ADC_WIDTH_BIT_DEFAULT=3,ADC_WIDTH_MAX}adc_bits_width_t; typedef enum{${numbered('ADC1_CHANNEL_',10)},ADC1_CHANNEL_MAX}adc1_channel_t; typedef enum{${numbered('ADC2_CHANNEL_',10)},ADC2_CHANNEL_MAX}adc2_channel_t;
#define ADC_WIDTH_9Bit ADC_WIDTH_BIT_9
#define ADC_WIDTH_10Bit ADC_WIDTH_BIT_10
#define ADC_WIDTH_11Bit ADC_WIDTH_BIT_11
#define ADC_WIDTH_12Bit ADC_WIDTH_BIT_12
extern uint8_t __adc_atten[20]; extern uint8_t __adc_width;
esp_err_t adc1_config_width(adc_bits_width_t w); esp_err_t adc1_config_channel_atten(adc1_channel_t c,adc_atten_t a); esp_err_t adc2_config_channel_atten(adc2_channel_t c,adc_atten_t a); int adc1_get_raw(adc1_channel_t c); esp_err_t adc2_get_raw(adc2_channel_t c,adc_bits_width_t w,int*v);
#define adc_power_acquire() ((void)0)
#define adc_power_release() ((void)0)
#define adc_power_on() ((void)0)
#define adc_power_off() ((void)0)
`;
 own['esp_adc_cal.h']=`#include <driver/adc.h>
typedef enum{ESP_ADC_CAL_VAL_EFUSE_VREF,ESP_ADC_CAL_VAL_EFUSE_TP,ESP_ADC_CAL_VAL_DEFAULT_VREF}esp_adc_cal_value_t; typedef struct{int adc_num;adc_atten_t atten;adc_bits_width_t bit_width;uint32_t coeff_a;uint32_t coeff_b;uint32_t vref;}esp_adc_cal_characteristics_t;
esp_adc_cal_value_t esp_adc_cal_characterize(int unit,adc_atten_t a,adc_bits_width_t w,uint32_t vref,esp_adc_cal_characteristics_t*c); uint32_t esp_adc_cal_raw_to_voltage(uint32_t raw,const esp_adc_cal_characteristics_t*c);
#define esp_adc_cal_check_efuse(v) ESP_OK
`;
 own['esp_adc/adc_oneshot.h']=`#include <hal/adc_types.h>
typedef struct adc_oneshot_unit_ctx_t{int unit;uint8_t atten[10];uint8_t bits[10];}*adc_oneshot_unit_handle_t; typedef struct{adc_unit_t unit_id;adc_oneshot_clk_src_t clk_src;adc_ulp_mode_t ulp_mode;}adc_oneshot_unit_init_cfg_t; typedef struct{adc_atten_t atten;adc_bitwidth_t bitwidth;}adc_oneshot_chan_cfg_t;
esp_err_t adc_oneshot_new_unit(const adc_oneshot_unit_init_cfg_t*c,adc_oneshot_unit_handle_t*out); esp_err_t adc_oneshot_config_channel(adc_oneshot_unit_handle_t u,adc_channel_t n,const adc_oneshot_chan_cfg_t*c); esp_err_t adc_oneshot_read(adc_oneshot_unit_handle_t u,adc_channel_t n,int*v); esp_err_t adc_oneshot_del_unit(adc_oneshot_unit_handle_t u); esp_err_t adc_oneshot_io_to_channel(int pin,adc_unit_t*u,adc_channel_t*n); esp_err_t adc_oneshot_channel_to_io(adc_unit_t u,adc_channel_t n,int*pin); int __adc_pin(int unit,int channel); int __adc_channel(int pin); int __claim(int what,int n,int on);
`;
 own['esp_adc/adc_cali.h']=`#include <hal/adc_types.h>
typedef struct adc_cali_scheme_t{int atten;int bits;}*adc_cali_handle_t; esp_err_t adc_cali_raw_to_voltage(adc_cali_handle_t h,int raw,int*mv);
`;
 const scheme=(n,extra='')=>`typedef struct{adc_unit_t unit_id;adc_channel_t chan;adc_atten_t atten;adc_bitwidth_t bitwidth;${extra}}adc_cali_${n}_config_t; esp_err_t __cali_${n}(const adc_cali_${n}_config_t*c,adc_cali_handle_t*out); esp_err_t __cali_free(adc_cali_handle_t h);\n#define adc_cali_create_scheme_${n}(c,o) __cali_${n}(c,o)\n#define adc_cali_delete_scheme_${n}(h) __cali_free(h)\n#define ADC_CALI_SCHEME_${n.toUpperCase()}_SUPPORTED 1\n`;
 own['esp_adc/adc_cali_scheme.h']='#include <esp_adc/adc_cali.h>\n'+(id==='esp32'?scheme('line_fitting','uint32_t default_vref;'):scheme('curve_fitting'));
 own['esp_adc/adc_oneshot.h']+='esp_err_t adc_oneshot_get_calibrated_result(adc_oneshot_unit_handle_t u,struct adc_cali_scheme_t*c,adc_channel_t n,int*mv);\n';
 if(chip.dac.length){
  own['driver/dac.h']=`#include <esp_err.h>
typedef enum{DAC_CHANNEL_1,DAC_CHANNEL_2,DAC_CHANNEL_MAX}dac_channel_t; esp_err_t __dac(int n,int v);
#define DAC_CHAN_0 DAC_CHANNEL_1
#define DAC_CHAN_1 DAC_CHANNEL_2
#define DAC_CHANNEL_1_GPIO_NUM ${chip.dac[0]}
#define DAC_CHANNEL_2_GPIO_NUM ${chip.dac[1]}
#define dac_output_enable(n) __dac(n,-2)
#define dac_output_disable(n) __dac(n,-1)
#define dac_output_voltage(n,v) __dac(n,v)
`;
  own['driver/dac_oneshot.h']=`#include <driver/dac.h>
typedef struct dac_oneshot_s{int n;}*dac_oneshot_handle_t; typedef struct{dac_channel_t chan_id;}dac_oneshot_config_t; esp_err_t dac_oneshot_new_channel(const dac_oneshot_config_t*c,dac_oneshot_handle_t*out); esp_err_t dac_oneshot_del_channel(dac_oneshot_handle_t h); int __claim(int what,int n,int on);
#define dac_oneshot_output_voltage(h,v) __dac((h)->n,v)
`;
 }
 own['driver/timer.h']=`#include <esp_err.h>
#include <esp_attr.h>
typedef enum{TIMER_GROUP_0,TIMER_GROUP_1,TIMER_GROUP_MAX}timer_group_t; typedef enum{TIMER_0,TIMER_1,TIMER_MAX}timer_idx_t; typedef enum{TIMER_COUNT_DOWN,TIMER_COUNT_UP}timer_count_dir_t; typedef enum{TIMER_PAUSE,TIMER_START}timer_start_t; typedef enum{TIMER_ALARM_DIS,TIMER_ALARM_EN}timer_alarm_t; typedef enum{TIMER_AUTORELOAD_DIS,TIMER_AUTORELOAD_EN}timer_autoreload_t; typedef enum{TIMER_INTR_LEVEL}timer_intr_mode_t; typedef struct{timer_alarm_t alarm_en;timer_start_t counter_en;timer_intr_mode_t intr_type;timer_count_dir_t counter_dir;timer_autoreload_t auto_reload;int clk_src;uint32_t divider;}timer_config_t; typedef bool(*timer_isr_t)(void*arg);
#define TIMER_BASE_CLK 80000000
esp_err_t timer_init(timer_group_t g,timer_idx_t n,const timer_config_t*c); esp_err_t timer_isr_callback_add(timer_group_t g,timer_idx_t n,timer_isr_t f,void*arg,int flags); esp_err_t __timer(int g,int n,int what,uint64_t v); esp_err_t __timer_start(int g,int n,uint32_t hz,int up,int alarm,int reload,int on); esp_err_t __timer_isr(int g,int n,timer_isr_t f,void*arg); esp_err_t timer_get_counter_value(timer_group_t g,timer_idx_t n,uint64_t*v); esp_err_t timer_get_counter_time_sec(timer_group_t g,timer_idx_t n,double*v);
#define timer_set_counter_value(g,n,v) __timer(g,n,0,v)
#define timer_set_alarm_value(g,n,v) __timer(g,n,1,v)
#define timer_enable_intr(g,n) __timer(g,n,2,1)
#define timer_disable_intr(g,n) __timer(g,n,2,0)
#define timer_start(g,n) __timer(g,n,3,1)
#define timer_pause(g,n) __timer(g,n,3,0)
#define timer_set_alarm(g,n,e) __timer(g,n,2,e)
#define timer_deinit(g,n) __timer(g,n,3,0)
`;
 own['soc/uart_channel.h']='';own['esp_mac.h']='#include <esp_err.h>\ntypedef enum{ESP_MAC_WIFI_STA,ESP_MAC_WIFI_SOFTAP,ESP_MAC_BT,ESP_MAC_ETH,ESP_MAC_BASE,ESP_MAC_EFUSE_FACTORY}esp_mac_type_t; esp_err_t esp_read_mac(uint8_t*m,esp_mac_type_t t); esp_err_t esp_efuse_mac_get_default(uint8_t*m);\n#define MACSTR "%02x:%02x:%02x:%02x:%02x:%02x"\n#define MAC2STR(a) (a)[0],(a)[1],(a)[2],(a)[3],(a)[4],(a)[5]\n';
 own['esp_vfs_dev.h']=own['driver/uart_vfs.h'];own['freertos/portmacro.h']='#include <freertos/FreeRTOS.h>\n';own['freertos/projdefs.h']=own['freertos/portmacro.h'];own['esp_task.h']=own['freertos/portmacro.h'];own['esp_clk_tree.h']='';own['soc/clk_tree_defs.h']='';own['soc/soc_caps.h']='#include <sdkconfig.h>\n';own['esp_compiler.h']='#define likely(x) (x)\n#define unlikely(x) (x)\n';own['sys/cdefs.h']='#define __containerof(p,t,m) ((t*)((char*)(p)-offsetof(t,m)))\n#include <stddef.h>\n';own['driver/rmt_encoder.h']+=own['sys/cdefs.h'];own['esp_types.h']='#include <stdint.h>\n#include <stddef.h>\n#include <stdbool.h>\n';own['math.h']+=`#define M_TWOPI (M_PI*2.0)\n`;
 return own;
}

/** The drivers that are written in C. Each one is only read when a program uses it. */
export const sources={
...shared,
__streams:'int __streams[3];',__adc_atten:'uint8_t __adc_atten[20];',__adc_width:'uint8_t __adc_width=3;',
gpio_config:`esp_err_t gpio_config(const gpio_config_t*c){if(!c)return ESP_ERR_INVALID_ARG;esp_err_t e=__gpio_mask(c->pin_bit_mask,c->mode);if(e)return e;for(int n=0;n<GPIO_NUM_MAX;n++)if(c->pin_bit_mask>>n&1){__gpio(6,n,c->mode);__gpio(0,n,c->pull_up_en);__gpio(1,n,c->pull_down_en);__gpio(7,n,c->intr_type);__gpio(2,n,c->intr_type!=0);}return ESP_OK;}`,
gpio_reset_pin:`esp_err_t gpio_reset_pin(gpio_num_t n){return __gpio(8,n,0);}`,
gpio_set_direction:`esp_err_t gpio_set_direction(gpio_num_t n,gpio_mode_t m){return __gpio(6,n,m);}`,
gpio_set_pull_mode:`esp_err_t gpio_set_pull_mode(gpio_num_t n,gpio_pull_mode_t m){esp_err_t e=__gpio(0,n,m==GPIO_PULLUP_ONLY||m==GPIO_PULLUP_PULLDOWN);return e?e:__gpio(1,n,m==GPIO_PULLDOWN_ONLY||m==GPIO_PULLUP_PULLDOWN);}`,
gpio_set_intr_type:`esp_err_t gpio_set_intr_type(gpio_num_t n,gpio_int_type_t t){return __gpio(7,n,t);}`,
esp_timer_create:`esp_err_t esp_timer_create(const esp_timer_create_args_t*c,esp_timer_handle_t*out){if(!c||!c->callback||!out)return ESP_ERR_INVALID_ARG;*out=__esp_timer(c->callback,c->arg,c->dispatch_method==ESP_TIMER_ISR);return *out?ESP_OK:ESP_ERR_NO_MEM;}`,
esp_chip_info:`void esp_chip_info(esp_chip_info_t*c){c->model=__CHIP;c->features=CHIP_FEATURE_WIFI_BGN|CHIP_FEATURE_BLE;c->revision=300;c->cores=__CORES;}`,
ledc_timer_config:`esp_err_t ledc_timer_config(const ledc_timer_config_t*c){if(!c)return ESP_ERR_INVALID_ARG;return __ledc_timer(c->speed_mode,c->timer_num,c->freq_hz,c->duty_resolution,c->deconfigure);}`,
ledc_channel_config:`esp_err_t ledc_channel_config(const ledc_channel_config_t*c){if(!c)return ESP_ERR_INVALID_ARG;return __ledc_channel(c->speed_mode,c->channel,c->gpio_num,c->timer_sel,c->duty,c->hpoint,c->flags.output_invert);}`,
ledc_set_fade_with_step:`esp_err_t ledc_set_fade_with_step(ledc_mode_t m,ledc_channel_t n,uint32_t to,uint32_t scale,uint32_t cycles){uint32_t now=ledc_get_duty(m,n),d=to>now?to-now:now-to,hz=__ledc_get(3,m,n);return __ledc_fade(m,n,to,(int)((uint64_t)d*cycles*1000/(scale?scale:1)/(hz?hz:1)),0,0);}`,
uart_param_config:`esp_err_t uart_param_config(uart_port_t p,const uart_config_t*c){if(!c)return ESP_FAIL;return __uart_config(p,c->baud_rate,5+c->data_bits,c->parity,c->stop_bits==UART_STOP_BITS_1?1:2);}`,
adc1_config_width:`esp_err_t adc1_config_width(adc_bits_width_t w){if(w>=ADC_WIDTH_MAX)return ESP_ERR_INVALID_ARG;__adc_width=w;return ESP_OK;}`,
adc1_config_channel_atten:`esp_err_t adc1_config_channel_atten(adc1_channel_t c,adc_atten_t a){if(c<0||c>9||a>3)return ESP_ERR_INVALID_ARG;__adc_atten[c]=a;return ESP_OK;}`,
adc2_config_channel_atten:`esp_err_t adc2_config_channel_atten(adc2_channel_t c,adc_atten_t a){if(c<0||c>9||a>3)return ESP_ERR_INVALID_ARG;__adc_atten[10+c]=a;return ESP_OK;}`,
adc1_get_raw:`int adc1_get_raw(adc1_channel_t c){return __adc_read(0,c,c>=0&&c<10?__adc_atten[c]:0,9+__adc_width,0);}`,
adc2_get_raw:`esp_err_t adc2_get_raw(adc2_channel_t c,adc_bits_width_t w,int*v){int r=__adc_read(1,c,c>=0&&c<10?__adc_atten[10+c]:0,9+w,0);if(r<0)return ESP_ERR_INVALID_ARG;*v=r;return ESP_OK;}`,
esp_adc_cal_characterize:`esp_adc_cal_value_t esp_adc_cal_characterize(int unit,adc_atten_t a,adc_bits_width_t w,uint32_t vref,esp_adc_cal_characteristics_t*c){c->adc_num=unit;c->atten=a;c->bit_width=w;c->vref=vref;return ESP_ADC_CAL_VAL_EFUSE_VREF;}`,
esp_adc_cal_raw_to_voltage:`uint32_t esp_adc_cal_raw_to_voltage(uint32_t raw,const esp_adc_cal_characteristics_t*c){return __adc_mv(raw,c->atten,9+c->bit_width);}`,
adc_oneshot_new_unit:`esp_err_t adc_oneshot_new_unit(const adc_oneshot_unit_init_cfg_t*c,adc_oneshot_unit_handle_t*out){if(!c||!out||__adc_pin(c->unit_id,0)<0)return ESP_ERR_INVALID_ARG;adc_oneshot_unit_handle_t u=calloc(1,sizeof*u);if(!u)return ESP_ERR_NO_MEM;if(!__claim(0,c->unit_id,1)){free(u);return ESP_ERR_NOT_FOUND;}u->unit=c->unit_id;*out=u;return ESP_OK;}`,
adc_oneshot_config_channel:`esp_err_t adc_oneshot_config_channel(adc_oneshot_unit_handle_t u,adc_channel_t n,const adc_oneshot_chan_cfg_t*c){if(!u||!c||__adc_pin(u->unit,n)<0){__log(1,"adc_oneshot","adc_oneshot_config_channel(%d): invalid channel",0);return ESP_ERR_INVALID_ARG;}u->atten[n]=c->atten;u->bits[n]=c->bitwidth?c->bitwidth:12;return ESP_OK;}`,
adc_oneshot_read:`esp_err_t adc_oneshot_read(adc_oneshot_unit_handle_t u,adc_channel_t n,int*v){if(!u||!v)return ESP_ERR_INVALID_ARG;return __adc_read(u->unit,n,u->atten[n],u->bits[n]?u->bits[n]:12,v)<0?ESP_ERR_INVALID_ARG:ESP_OK;}`,
adc_oneshot_get_calibrated_result:`esp_err_t adc_oneshot_get_calibrated_result(adc_oneshot_unit_handle_t u,struct adc_cali_scheme_t*c,adc_channel_t n,int*mv){int raw;esp_err_t e=adc_oneshot_read(u,n,&raw);if(e)return e;*mv=__adc_mv(raw,c->atten,c->bits);return ESP_OK;}`,
adc_oneshot_del_unit:`esp_err_t adc_oneshot_del_unit(adc_oneshot_unit_handle_t u){if(!u)return ESP_ERR_INVALID_ARG;if(!__claim(0,u->unit,0))return ESP_ERR_NOT_FOUND;free(u);return ESP_OK;}`,
adc_oneshot_io_to_channel:`esp_err_t adc_oneshot_io_to_channel(int pin,adc_unit_t*u,adc_channel_t*n){int c=__adc_channel(pin);if(c<0)return ESP_ERR_NOT_FOUND;*u=c/10;*n=c%10;return ESP_OK;}`,
adc_oneshot_channel_to_io:`esp_err_t adc_oneshot_channel_to_io(adc_unit_t u,adc_channel_t n,int*pin){int p=__adc_pin(u,n);if(p<0)return ESP_ERR_INVALID_ARG;*pin=p;return ESP_OK;}`,
adc_cali_raw_to_voltage:`esp_err_t adc_cali_raw_to_voltage(adc_cali_handle_t h,int raw,int*mv){if(!h||!mv)return ESP_ERR_INVALID_ARG;*mv=__adc_mv(raw,h->atten,h->bits);return ESP_OK;}`,
__cali_line_fitting:`esp_err_t __cali_line_fitting(const adc_cali_line_fitting_config_t*c,adc_cali_handle_t*out){adc_cali_handle_t h=malloc(sizeof*h);if(!h)return ESP_ERR_NO_MEM;h->atten=c->atten;h->bits=c->bitwidth?c->bitwidth:12;*out=h;return ESP_OK;}`,
__cali_curve_fitting:`esp_err_t __cali_curve_fitting(const adc_cali_curve_fitting_config_t*c,adc_cali_handle_t*out){adc_cali_handle_t h=malloc(sizeof*h);if(!h)return ESP_ERR_NO_MEM;h->atten=c->atten;h->bits=c->bitwidth?c->bitwidth:12;*out=h;return ESP_OK;}`,
__cali_free:`esp_err_t __cali_free(adc_cali_handle_t h){free(h);return ESP_OK;}`,
dac_oneshot_new_channel:`esp_err_t dac_oneshot_new_channel(const dac_oneshot_config_t*c,dac_oneshot_handle_t*out){if(!c||!out||c->chan_id<0||c->chan_id>1)return ESP_ERR_INVALID_ARG;dac_oneshot_handle_t h=malloc(sizeof*h);if(!h)return ESP_ERR_NO_MEM;if(!__claim(1,c->chan_id,1)){free(h);return ESP_ERR_INVALID_STATE;}h->n=c->chan_id;*out=h;return __dac(h->n,-2);}`,
dac_oneshot_del_channel:`esp_err_t dac_oneshot_del_channel(dac_oneshot_handle_t h){if(!h)return ESP_ERR_INVALID_ARG;if(!__claim(1,h->n,0))return ESP_ERR_INVALID_STATE;__dac(h->n,-1);free(h);return ESP_OK;}`,
i2c_param_config:`esp_err_t i2c_param_config(i2c_port_t p,const i2c_config_t*c){if(!c)return ESP_ERR_INVALID_ARG;return __i2c_config(p,c->sda_io_num,c->scl_io_num,(c->sda_pullup_en?1:0)|(c->scl_pullup_en?2:0),c->master.clk_speed);}`,
i2c_master_write_to_device:`esp_err_t i2c_master_write_to_device(i2c_port_t p,uint8_t a,const uint8_t*b,size_t n,TickType_t t){i2c_cmd_handle_t c=i2c_cmd_link_create();i2c_master_start(c);i2c_master_write_byte(c,a<<1,1);if(n)i2c_master_write(c,b,n,1);i2c_master_stop(c);esp_err_t e=i2c_master_cmd_begin(p,c,t);i2c_cmd_link_delete(c);return e;}`,
i2c_master_read_from_device:`esp_err_t i2c_master_read_from_device(i2c_port_t p,uint8_t a,uint8_t*b,size_t n,TickType_t t){i2c_cmd_handle_t c=i2c_cmd_link_create();i2c_master_start(c);i2c_master_write_byte(c,a<<1|1,1);i2c_master_read(c,b,n,2);i2c_master_stop(c);esp_err_t e=i2c_master_cmd_begin(p,c,t);i2c_cmd_link_delete(c);return e;}`,
i2c_master_write_read_device:`esp_err_t i2c_master_write_read_device(i2c_port_t p,uint8_t a,const uint8_t*w,size_t nw,uint8_t*r,size_t nr,TickType_t t){i2c_cmd_handle_t c=i2c_cmd_link_create();i2c_master_start(c);i2c_master_write_byte(c,a<<1,1);i2c_master_write(c,w,nw,1);i2c_master_start(c);i2c_master_write_byte(c,a<<1|1,1);i2c_master_read(c,r,nr,2);i2c_master_stop(c);esp_err_t e=i2c_master_cmd_begin(p,c,t);i2c_cmd_link_delete(c);return e;}`,
i2c_new_master_bus:`esp_err_t i2c_new_master_bus(const i2c_master_bus_config_t*c,i2c_master_bus_handle_t*out){if(!c||!out)return ESP_ERR_INVALID_ARG;int p=c->i2c_port;if(p<0){p=0;while(__i2c_on(p)==1)p++;if(__i2c_on(p)<0)return ESP_ERR_NOT_FOUND;}else if(__i2c_on(p)==1)return ESP_ERR_INVALID_STATE;esp_err_t e=__i2c_config(p,c->sda_io_num,c->scl_io_num,c->flags.enable_internal_pullup?3:0,100000);if(!e)e=__i2c_install(p,1);if(e)return e;i2c_master_bus_handle_t b=malloc(sizeof*b);if(!b)return ESP_ERR_NO_MEM;b->port=p;*out=b;return ESP_OK;}`,
i2c_del_master_bus:`esp_err_t i2c_del_master_bus(i2c_master_bus_handle_t b){esp_err_t e=i2c_driver_delete(b->port);free(b);return e;}`,
i2c_master_bus_add_device:`esp_err_t i2c_master_bus_add_device(i2c_master_bus_handle_t b,const i2c_device_config_t*c,i2c_master_dev_handle_t*out){if(!b||!c||!out||!c->scl_speed_hz)return ESP_ERR_INVALID_ARG;i2c_master_dev_handle_t d=malloc(sizeof*d);if(!d)return ESP_ERR_NO_MEM;d->port=b->port;d->address=c->device_address;d->hz=c->scl_speed_hz;*out=d;return ESP_OK;}`,
i2c_master_bus_rm_device:`esp_err_t i2c_master_bus_rm_device(i2c_master_dev_handle_t d){free(d);return ESP_OK;}`,
spi_bus_initialize:`esp_err_t spi_bus_initialize(spi_host_device_t h,const spi_bus_config_t*c,spi_dma_chan_t d){if(!c)return ESP_ERR_INVALID_ARG;return __spi_bus(h,c->mosi_io_num,c->miso_io_num,c->sclk_io_num,c->max_transfer_sz?c->max_transfer_sz:d?4092:64);}`,
spi_bus_add_device:`esp_err_t spi_bus_add_device(spi_host_device_t h,const spi_device_interface_config_t*c,spi_device_handle_t*out){if(!c||!out)return ESP_ERR_INVALID_ARG;esp_err_t e=__spi_device(h,c->spics_io_num,(c->flags&SPI_DEVICE_POSITIVE_CS)!=0,c->clock_speed_hz,c->mode);if(e)return e;spi_device_handle_t d=calloc(1,sizeof*d);if(!d)return ESP_ERR_NO_MEM;d->host=h;d->c=*c;*out=d;return ESP_OK;}`,
spi_bus_remove_device:`esp_err_t spi_bus_remove_device(spi_device_handle_t d){free(d);return ESP_OK;}`,
spi_device_transmit:`esp_err_t spi_device_transmit(spi_device_handle_t d,spi_transaction_t*t){if(!d||!t)return ESP_ERR_INVALID_ARG;if(d->c.pre_cb)d->c.pre_cb(t);int half=(d->c.flags&SPI_DEVICE_HALFDUPLEX)!=0;const void*tx=t->flags&SPI_TRANS_USE_TXDATA?(const void*)t->tx_data:t->tx_buffer;void*rx=t->flags&SPI_TRANS_USE_RXDATA?(void*)t->rx_data:t->rx_buffer;int nr=t->rxlength?t->rxlength:half?0:t->length;esp_err_t e=__spi_run(d->host,d->c.spics_io_num,d->c.mode,d->c.clock_speed_hz,d->c.flags,(t->flags&SPI_TRANS_CS_KEEP_ACTIVE)!=0,d->c.command_bits,t->cmd,d->c.address_bits,t->addr,d->c.dummy_bits,tx,t->length,rx,nr);if(!e&&d->c.post_cb)d->c.post_cb(t);return e;}`,
spi_device_queue_trans:`esp_err_t spi_device_queue_trans(spi_device_handle_t d,spi_transaction_t*t,TickType_t n){int most=d->c.queue_size<16?d->c.queue_size:16;if(d->to-d->from>=most)return ESP_ERR_TIMEOUT;esp_err_t e=spi_device_transmit(d,t);if(!e)d->done[d->to++%16]=t;return e;}`,
spi_device_get_trans_result:`esp_err_t spi_device_get_trans_result(spi_device_handle_t d,spi_transaction_t**t,TickType_t n){if(d->from==d->to)return ESP_ERR_TIMEOUT;*t=d->done[d->from++%16];return ESP_OK;}`,
spi_device_get_actual_freq:`esp_err_t spi_device_get_actual_freq(spi_device_handle_t d,int*khz){int n=(80000000+d->c.clock_speed_hz-1)/d->c.clock_speed_hz;*khz=80000/(n<1?1:n);return ESP_OK;}`,
gptimer_new_timer:`esp_err_t gptimer_new_timer(const gptimer_config_t*c,gptimer_handle_t*out){if(!c||!out||!c->resolution_hz)return ESP_ERR_INVALID_ARG;*out=__gptimer(c->resolution_hz,c->direction==GPTIMER_COUNT_UP);return *out?ESP_OK:ESP_ERR_NOT_FOUND;}`,
gptimer_register_event_callbacks:`esp_err_t gptimer_register_event_callbacks(gptimer_handle_t t,const gptimer_event_callbacks_t*c,void*arg){return __gptimer_do(t,6,(uint32_t)c->on_alarm,(uint32_t)arg,0);}`,
gptimer_set_alarm_action:`esp_err_t gptimer_set_alarm_action(gptimer_handle_t t,const gptimer_alarm_config_t*c){return c?__gptimer_do(t,7,c->alarm_count,c->reload_count,1|(c->flags.auto_reload_on_alarm?2:0)):__gptimer_do(t,7,0,0,0);}`,
gptimer_get_raw_count:`esp_err_t gptimer_get_raw_count(gptimer_handle_t t,uint64_t*v){return __gptimer_do(t,8,(uint32_t)v,0,0);}`,
timer_init:`esp_err_t timer_init(timer_group_t g,timer_idx_t n,const timer_config_t*c){if(!c||c->divider<2||c->divider>65536)return ESP_ERR_INVALID_ARG;return __timer_start(g,n,TIMER_BASE_CLK/c->divider,c->counter_dir==TIMER_COUNT_UP,c->alarm_en,c->auto_reload,c->counter_en);}`,
timer_isr_callback_add:`esp_err_t timer_isr_callback_add(timer_group_t g,timer_idx_t n,timer_isr_t f,void*arg,int flags){return __timer_isr(g,n,f,arg);}`,
timer_get_counter_value:`esp_err_t timer_get_counter_value(timer_group_t g,timer_idx_t n,uint64_t*v){return __timer(g,n,4,(uint32_t)v);}`,
timer_get_counter_time_sec:`esp_err_t timer_get_counter_time_sec(timer_group_t g,timer_idx_t n,double*v){return __timer(g,n,5,(uint32_t)v);}`,
pcnt_new_unit:`esp_err_t pcnt_new_unit(const pcnt_unit_config_t*c,pcnt_unit_handle_t*out){if(!c||!out||c->low_limit>=0||c->high_limit<=0||c->low_limit<-32768||c->high_limit>32767)return ESP_ERR_INVALID_ARG;*out=__pcnt(c->low_limit,c->high_limit,c->flags.accum_count);return ESP_OK;}`,
pcnt_new_channel:`esp_err_t pcnt_new_channel(pcnt_unit_handle_t u,const pcnt_chan_config_t*c,pcnt_channel_handle_t*out){if(!u||!c||!out)return ESP_ERR_INVALID_ARG;*out=__pcnt_channel(u,c->edge_gpio_num,c->level_gpio_num,c->flags.invert_edge_input|c->flags.invert_level_input<<1);return *out?ESP_OK:ESP_ERR_NOT_FOUND;}`,
pcnt_unit_get_count:`esp_err_t pcnt_unit_get_count(pcnt_unit_handle_t u,int*v){return __pcnt_do(u,7,(int)v,0);}`,
pcnt_unit_register_event_callbacks:`esp_err_t pcnt_unit_register_event_callbacks(pcnt_unit_handle_t u,const pcnt_event_callbacks_t*c,void*arg){return __pcnt_do(u,8,(int)c->on_reach,(int)arg);}`,
__rmt_bytes:`typedef struct{rmt_encoder_t base;rmt_bytes_encoder_config_t c;}__rmt_bytes_t; size_t __rmt_bytes(rmt_encoder_t*e,rmt_channel_handle_t c,const void*p,size_t n,rmt_encode_state_t*st){__rmt_bytes_t*b=(__rmt_bytes_t*)e;const uint8_t*d=p;for(size_t i=0;i<n;i++)for(int k=0;k<8;k++)__rmt_push(c,(b->c.flags.msb_first?d[i]>>(7-k)&1:d[i]>>k&1)?b->c.bit1.val:b->c.bit0.val);*st=RMT_ENCODING_COMPLETE;return n*8;}`,
__rmt_copy:`size_t __rmt_copy(rmt_encoder_t*e,rmt_channel_handle_t c,const void*p,size_t n,rmt_encode_state_t*st){const rmt_symbol_word_t*d=p;for(size_t i=0;i<n/4;i++)__rmt_push(c,d[i].val);*st=RMT_ENCODING_COMPLETE;return n/4;}`,
__rmt_same:`esp_err_t __rmt_same(rmt_encoder_t*e){return ESP_OK;}`,__rmt_drop:`esp_err_t __rmt_drop(rmt_encoder_t*e){free(e);return ESP_OK;}`,
rmt_new_bytes_encoder:`size_t __rmt_bytes(rmt_encoder_t*e,rmt_channel_handle_t c,const void*p,size_t n,rmt_encode_state_t*st);esp_err_t __rmt_same(rmt_encoder_t*e);esp_err_t __rmt_drop(rmt_encoder_t*e);esp_err_t rmt_new_bytes_encoder(const rmt_bytes_encoder_config_t*c,rmt_encoder_handle_t*out){struct{rmt_encoder_t base;rmt_bytes_encoder_config_t c;}*b=calloc(1,sizeof*b);if(!b)return ESP_ERR_NO_MEM;b->base.encode=__rmt_bytes;b->base.reset=__rmt_same;b->base.del=__rmt_drop;b->c=*c;*out=&b->base;return ESP_OK;}`,
rmt_new_copy_encoder:`size_t __rmt_copy(rmt_encoder_t*e,rmt_channel_handle_t c,const void*p,size_t n,rmt_encode_state_t*st);esp_err_t __rmt_same(rmt_encoder_t*e);esp_err_t __rmt_drop(rmt_encoder_t*e);esp_err_t rmt_new_copy_encoder(const rmt_copy_encoder_config_t*c,rmt_encoder_handle_t*out){rmt_encoder_t*b=calloc(1,sizeof*b);if(!b)return ESP_ERR_NO_MEM;b->encode=__rmt_copy;b->reset=__rmt_same;b->del=__rmt_drop;*out=b;return ESP_OK;}`,
rmt_new_tx_channel:`esp_err_t rmt_new_tx_channel(const rmt_tx_channel_config_t*c,rmt_channel_handle_t*out){if(!c||!out||!c->resolution_hz)return ESP_ERR_INVALID_ARG;*out=__rmt(c->gpio_num,c->resolution_hz,c->flags.invert_out);return *out?ESP_OK:ESP_ERR_NOT_FOUND;}`,
rmt_transmit:`esp_err_t rmt_transmit(rmt_channel_handle_t c,rmt_encoder_handle_t e,const void*p,size_t n,const rmt_transmit_config_t*t){rmt_encode_state_t st=0;esp_err_t r=__rmt_do(c,4,0,0);if(r)return r;e->reset(e);for(int i=0;i<100000;i++){st=0;e->encode(e,c,p,n,&st);if(st&RMT_ENCODING_COMPLETE)break;}return __rmt_do(c,1,t?t->loop_count:0,t?t->flags.eot_level:0);}`,
led_strip_new_rmt_device:`esp_err_t led_strip_new_rmt_device(const led_strip_config_t*c,const led_strip_rmt_config_t*r,led_strip_handle_t*out){led_strip_handle_t s=calloc(1,sizeof*s);uint32_t hz=r&&r->resolution_hz?r->resolution_hz:10000000;if(!s)return ESP_ERR_NO_MEM;s->n=c->max_leds;s->bytes=c->led_pixel_format==LED_PIXEL_FORMAT_GRBW||c->color_component_format==LED_STRIP_COLOR_COMPONENT_FMT_GRBW?4:3;s->rgb=c->color_component_format==LED_STRIP_COLOR_COMPONENT_FMT_RGB;s->p=calloc(s->n,s->bytes);rmt_tx_channel_config_t t={.gpio_num=c->strip_gpio_num,.resolution_hz=hz,.mem_block_symbols=64,.trans_queue_depth=4};esp_err_t e=rmt_new_tx_channel(&t,&s->c);if(e)return e;rmt_bytes_encoder_config_t b={.bit0={.level0=1,.duration0=0.3*hz/1000000,.level1=0,.duration1=0.9*hz/1000000},.bit1={.level0=1,.duration0=0.9*hz/1000000,.level1=0,.duration1=0.3*hz/1000000},.flags.msb_first=1};rmt_new_bytes_encoder(&b,&s->e);*out=s;return ESP_OK;}`,
led_strip_set_pixel:`esp_err_t led_strip_set_pixel(led_strip_handle_t s,uint32_t i,uint32_t r,uint32_t g,uint32_t b){if(i>=s->n)return ESP_ERR_INVALID_ARG;uint8_t*p=s->p+i*s->bytes;p[0]=s->rgb?r:g;p[1]=s->rgb?g:r;p[2]=b;if(s->bytes>3)p[3]=0;return ESP_OK;}`,
led_strip_set_pixel_hsv:`esp_err_t led_strip_set_pixel_hsv(led_strip_handle_t s,uint32_t i,uint16_t h,uint8_t sat,uint8_t v){uint32_t mx=v,mn=mx*(255-sat)/255,k=h/60,d=h%60,a=(mx-mn)*d/60,r=mx,g=mx,b=mx;switch(k){case 0:g=mn+a;b=mn;break;case 1:r=mx-a;b=mn;break;case 2:r=mn;b=mn+a;break;case 3:r=mn;g=mx-a;break;case 4:r=mn+a;g=mn;break;default:g=mn;b=mx-a;}return led_strip_set_pixel(s,i,r,g,b);}`,
led_strip_refresh:`esp_err_t led_strip_refresh(led_strip_handle_t s){rmt_transmit_config_t t={0};rmt_enable(s->c);esp_err_t e=rmt_transmit(s->c,s->e,s->p,s->n*s->bytes,&t);if(!e)e=rmt_tx_wait_all_done(s->c,-1);rmt_disable(s->c);return e;}`,
led_strip_clear:`esp_err_t led_strip_clear(led_strip_handle_t s){memset(s->p,0,s->n*s->bytes);return led_strip_refresh(s);}`,
led_strip_del:`esp_err_t led_strip_del(led_strip_handle_t s){rmt_del_channel(s->c);free(s->p);free(s);return ESP_OK;}`,
gettimeofday:`int64_t esp_timer_get_time(void);int gettimeofday(struct timeval*t,void*z){int64_t n=esp_timer_get_time();t->tv_sec=n/1000000;t->tv_usec=n%1000000;return 0;}`,
time:`int64_t esp_timer_get_time(void);time_t time(time_t*t){time_t n=esp_timer_get_time()/1000000;if(t)*t=n;return n;}`,
sleep:`int usleep(uint32_t us);unsigned int sleep(unsigned int s){while(s--)usleep(1000000);return 0;}`,
};
