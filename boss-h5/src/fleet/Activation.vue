<script setup lang="ts">
import { ref } from 'vue'

const cards = [
  ['📥', '凭证自动抓取', '拍照即入库'],
  ['🧠', '费用智能归类', '每笔自动分类'],
  ['💰', '利润实时核算', '账目天天清'],
  ['✨', '看板 + 智能问答', '每日推送 · 随问随答'],
]
const name = ref('')
const phone = ref('')
const size = ref('')
const error = ref('')
const done = ref(false)

function submit() {
  if (!name.value.trim()) error.value = '请填写您的称呼'
  else if (!/^1\d{10}$/.test(phone.value)) error.value = '请填写正确的 11 位手机号'
  else if (!size.value) error.value = '请选择车队规模'
  else {
    name.value = phone.value = size.value = error.value = ''
    done.value = true
  }
}
</script>
<template>
  <div id="leadView">
    <div class="hero">
      <h1>让每一趟车<br />都<em>算得清、管得住</em></h1>
      <div class="mascot" aria-hidden="true">
        <div class="ant" />
        <div class="body" />
        <div class="face"><span class="eye" /><span class="eye" /></div>
        <div class="mouth" />
      </div>
    </div>
    <div class="sec vgrid">
      <div v-for="[icon, title, desc] in cards" :key="title" class="vcard">
        <div class="vci">{{ icon }}</div>
        <div class="vtxt">
          <div class="vct">{{ title }}</div>
          <div class="vcd">{{ desc }}</div>
        </div>
      </div>
    </div>
    <div class="sec">
      <form class="form-card" @submit.prevent="submit" @input="error = ''">
        <div v-if="done" class="form-ok" role="status">
          <div class="ico">🎉</div>
          <h3>提交成功！</h3>
          <p>本次为开通流程演示，资料未上传。</p>
        </div>
        <template v-else>
          <div class="fh">
            <h2>免费开通体验</h2>
            <p>顾问 24 小时内联系你</p>
          </div>
          <div class="fld">
            <label for="name">您的称呼<i>*</i></label
            ><input id="name" v-model="name" placeholder="请输入姓名" autocomplete="name" maxlength="40" />
          </div>
          <div class="fld">
            <label for="phone">手机号码<i>*</i></label
            ><input
              id="phone"
              v-model="phone"
              type="tel"
              inputmode="numeric"
              maxlength="11"
              placeholder="用于顾问与您联系"
              autocomplete="tel"
            />
          </div>
          <div class="fld">
            <label id="sizes">车队规模<i>*</i></label>
            <div class="size-opts" role="radiogroup" aria-labelledby="sizes">
              <label
                v-for="opt in ['1-10 台', '11-30 台', '30 台以上']"
                :key="opt"
                :class="{ selected: size === opt }"
              >
                <input v-model="size" type="radio" name="size" :value="opt" />{{ opt }}
              </label>
            </div>
          </div>
          <p v-if="error" role="alert">{{ error }}</p>
          <button class="submit" type="submit">立即免费开通 →</button>
          <p class="demo-note">仅演示，资料不会上传</p>
        </template>
      </form>
    </div>
  </div>
</template>
