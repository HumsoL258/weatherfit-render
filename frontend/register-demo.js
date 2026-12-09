'use strict';

const registrationExamples = {
  email: {label: '示例邮箱', contact: 'demo@example.com', name: '邮箱注册'},
  phone: {label: '示例手机号', contact: '138 •••• 0000', name: '手机短信注册'}
};

const form = document.getElementById('registration-form');
const complete = document.getElementById('registration-complete');
const methods = [...form.querySelectorAll('[data-method]')];
let registrationMethod = 'email';

for (const button of methods) {
  button.addEventListener('click', () => {
    registrationMethod = button.dataset.method;
    const example = registrationExamples[registrationMethod];
    for (const option of methods) option.setAttribute('aria-pressed', String(option === button));
    document.getElementById('registration-label').textContent = example.label;
    document.getElementById('registration-contact').value = example.contact;
  });
}

form.addEventListener('submit', event => {
  event.preventDefault();
  document.getElementById('registration-summary').textContent =
    '已体验' + registrationExamples[registrationMethod].name + '流程。';
  form.hidden = true;
  complete.hidden = false;
  document.getElementById('registration-result').focus();
});

document.getElementById('registration-restart').addEventListener('click', () => {
  complete.hidden = true;
  form.hidden = false;
  methods.find(button => button.dataset.method === registrationMethod).focus();
});
